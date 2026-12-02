import { useCallback, useEffect, useState, type FormEvent } from "react"
import { api } from "../api"
import { Icon } from "../Icon"
import type { Desa } from "../data"
import { IZIN_LABEL, ROLE_LABEL, can, rolesCreatableBy, type Role, type User } from "../store"
import AkunWizard from "./AkunWizard"
import Kredensial, { type Kred } from "./Kredensial"
import ScopePicker from "./ScopePicker"
import { aksiLabel } from "./aksi"
import { Badge, DataTable, Drawer, Pager, Rincian, useConfirm } from "./ui"
import { useKembaliMenutup, useMyDesa, waktuRelatif, wilayahText } from "./shared"

type Rows = { total: number; rows: User[] }
const PER = 30

export default function Akun({ user }: { user: User }) {
  const desa = useMyDesa(user)
  const [mode, setMode] = useState<"daftar" | "buat" | { ubah: User } | { aktivitas: User }>("daftar")
  const [reset, setReset] = useState<Kred | null>(null)
  const [q, setQ] = useState("")
  const [role, setRole] = useState<"" | Role>("")
  const [aktif, setAktif] = useState<"" | "1" | "0">("")
  const [page, setPage] = useState(0)
  const [data, setData] = useState<Rows | null>(null)
  const [pesan, setPesan] = useState<string | null>(null)
  const { tanya, dialog } = useConfirm()
  const [detail, setDetail] = useState<User | null>(null)

  const muat = useCallback(async () => {
    const p = new URLSearchParams({ q, role, aktif, limit: String(PER), offset: String(page * PER) })
    const { data: d } = await api<Rows>("GET", `/api/akun?${p}`)
    if (d.error) setPesan(d.error)
    else setData(d as Rows)
  }, [q, role, aktif, page])
  useEffect(() => {
    const t = setTimeout(muat, q ? 250 : 0) // tunda sedikit saat mengetik
    return () => clearTimeout(t)
  }, [muat, q])
  useKembaliMenutup(mode === "daftar" ? "" : "sub", () => (setMode("daftar"), muat()))

  if (!can(user, "akun.kelola")) return <p className="ad-empty">Akun Anda tidak punya hak mengelola akun lain.</p>
  if (!desa) return <p className="ad-muted">Memuat…</p>
  const semuaDesa = desa as Desa[]

  if (mode === "buat") return <AkunWizard actor={user} desa={semuaDesa} onDone={() => (setMode("daftar"), muat())} />
  if (typeof mode === "object" && "ubah" in mode) return <Ubah actor={user} desa={semuaDesa} akun={mode.ubah} onDone={() => (setMode("daftar"), muat())} />
  if (typeof mode === "object" && "aktivitas" in mode) return <Aktivitas akun={mode.aktivitas} onBack={() => setMode("daftar")} />

  const aksi = async (u: User, path: string, body?: unknown) => {
    setPesan(null)
    const { data: d } = await api<{ sandi?: string; username?: string }>("POST", `/api/akun/${u.id}/${path}`, body ?? {})
    if (d.error) return setPesan(d.error)
    if (path === "reset" && d.sandi) setReset({ nama: u.nama, username: u.username, sandi: d.sandi, wilayah: wilayahText(u.scope, semuaDesa) })
    muat()
  }

  return (
    <>
      <div className="ad-head">
        <h1 className="ad-title">Akun</h1>
        {rolesCreatableBy(user).length > 0 && (
          <button className="ad-primary" onClick={() => (setPesan(null), setReset(null), setMode("buat"))}>
            <Icon name="plus" size={18} /> Buat akun
          </button>
        )}
      </div>

      {reset && (
        <>
          <Kredensial rows={[reset]} judul="Kata sandi sementara baru" catatan="Semua perangkat akun ini sudah dikeluarkan." />
          <button className="ad-secondary" onClick={() => setReset(null)}>Tutup</button>
        </>
      )}
      {pesan && <p className="ad-error" role="alert">{pesan}</p>}

      <div className="ad-filters">
        <input type="search" placeholder="Cari nama atau nama pengguna" aria-label="Cari akun" value={q} onChange={(e) => (setQ(e.target.value), setPage(0))} />
        <select aria-label="Peran" value={role} onChange={(e) => (setRole(e.target.value as Role | ""), setPage(0))}>
          <option value="">Semua peran</option>
          {rolesCreatableBy(user).map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}
        </select>
        <select aria-label="Status" value={aktif} onChange={(e) => (setAktif(e.target.value as "" | "1" | "0"), setPage(0))}>
          <option value="">Semua status</option>
          <option value="1">Aktif</option>
          <option value="0">Nonaktif</option>
        </select>
      </div>

      <DataTable
        caption="Daftar akun"
        loading={!data}
        rows={data?.rows ?? []}
        rowKey={(u) => u.id}
        onRowClick={setDetail}
        rowTone={(u) => (u.aktif ? undefined : "off")}
        empty={q || role || aktif ? "Tidak ada akun yang cocok dengan pencarian." : 'Belum ada akun di wilayah Anda. Tekan "Buat akun".'}
        cols={[
          { key: "nama", head: "Nama", cell: (u) => (<><strong>{u.nama}</strong><small className="mono">@{u.username}</small></>) },
          { key: "peran", head: "Peran", cell: (u) => <span className={`ad-role ad-role-${u.role}`}>{ROLE_LABEL[u.role]}</span> },
          { key: "wil", head: "Wilayah", cell: (u) => wilayahText(u.scope, semuaDesa) },
          { key: "st", head: "Status", cell: (u) => {
            const lewat = !!u.expires_at && u.expires_at < new Date().toISOString().slice(0, 10)
            return (
              <span className="ad-chips-inline">
                <Badge tone={u.aktif ? "green" : undefined}>{u.aktif ? "Aktif" : "Nonaktif"}</Badge>
                {u.terkunci && <Badge tone="red">Terkunci</Badge>}
                {lewat && <Badge tone="red">Kedaluwarsa</Badge>}
                {u.must_change && <Badge tone="orange">Belum ganti sandi</Badge>}
              </span>
            )
          } },
          { key: "masuk", head: "Terakhir masuk", className: "nowrap", cell: (u) => (<>{u.last_login ? waktuRelatif(u.last_login) : "Belum pernah"}{u.expires_at && <small>berlaku s.d. {u.expires_at}</small>}</>) },
          { key: "aksi", head: <span className="ad-sr">Aksi</span>, className: "aksi", cell: (u) => (
            <div className="ad-actions">
              <button className="ad-secondary ad-sm" onClick={() => setMode({ ubah: u })}><Icon name="edit" size={14} /> Ubah</button>
              <button className="ad-secondary ad-sm" onClick={() => tanya(`Buat kata sandi baru untuk ${u.nama}?`, "Kata sandi lama tidak berlaku lagi dan semua perangkatnya keluar. Kata sandi sementara tampil sekali.", "Buat kata sandi baru", () => aksi(u, "reset", {}))}>Reset sandi</button>
              {u.terkunci && <button className="ad-secondary ad-sm" onClick={() => aksi(u, "buka-kunci")}>Buka kunci</button>}
              <button className={u.aktif ? "ad-danger ad-sm" : "ad-secondary ad-sm"} onClick={() => (u.aktif ? tanya(`Nonaktifkan ${u.nama}?`, "Akun langsung keluar dari semua perangkat dan tidak bisa masuk sampai diaktifkan lagi. Data yang pernah dibuatnya tetap ada.", "Nonaktifkan", () => aksi(u, "aktif", { aktif: false }), true) : aksi(u, "aktif", { aktif: true }))}>{u.aktif ? "Nonaktifkan" : "Aktifkan"}</button>
              <button className="ad-secondary ad-sm" onClick={() => setMode({ aktivitas: u })} aria-label={`Aktivitas ${u.nama}`}><Icon name="history" size={14} /></button>
            </div>
          ) },
        ]}
      />
      <Pager total={data?.total ?? 0} page={page + 1} per={PER} onPage={(p) => setPage(p - 1)} />
      {dialog}
      {detail && (
        <Drawer
          title={detail.nama}
          sub={<>@{detail.username} · {ROLE_LABEL[detail.role]}</>}
          onClose={() => setDetail(null)}
          footer={
            <div className="ad-actions">
              <button className="ad-primary" onClick={() => (setDetail(null), setMode({ ubah: detail }))}><Icon name="edit" size={16} /> Ubah</button>
              <button className="ad-secondary" onClick={() => (setDetail(null), setMode({ aktivitas: detail }))}><Icon name="history" size={16} /> Aktivitas</button>
              <button className="ad-secondary" onClick={() => setDetail(null)}>Tutup</button>
            </div>
          }
        >
          <Rincian judul="Akun" items={[
            ["Status", detail.aktif ? "Aktif" : "Nonaktif"], ["Wilayah", wilayahText(detail.scope, semuaDesa, 8)], ["No. HP", detail.hp],
            ["Terakhir masuk", detail.last_login ? waktuRelatif(detail.last_login) : "Belum pernah"], ["Berlaku sampai", detail.expires_at], ["Sandi", detail.must_change ? "Masih sementara (belum diganti)" : "Sudah diganti"],
          ]} />
          <Rincian judul="Hak tambahan" items={[["Ditambah", detail.izin_tambah.map((i) => IZIN_LABEL[i]).join("; ")], ["Dicabut", detail.izin_cabut.map((i) => IZIN_LABEL[i]).join("; ")]]} />
        </Drawer>
      )}
    </>
  )
}

function Ubah({ actor, desa, akun, onDone }: { actor: User; desa: Desa[]; akun: User; onDone: () => void }) {
  const [nama, setNama] = useState(akun.nama)
  const [username, setUsername] = useState(akun.username)
  const [hp, setHp] = useState(akun.hp ?? "")
  const [berlaku, setBerlaku] = useState(akun.expires_at ?? "")
  const [scope, setScope] = useState(akun.scope)
  const [error, setError] = useState<string | null>(null)
  const sempit = scope.length < akun.scope.length || akun.scope.some((c) => !scope.includes(c))

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (sempit && !window.confirm("Wilayah akun ini berubah. Data yang sudah dibuatnya tetap tersimpan, tetapi akses ke wilayah yang dilepas hilang. Lanjutkan?")) return
    const { data } = await api("PUT", `/api/akun/${akun.id}`, { nama, username, hp, expires_at: berlaku, scope })
    if (data.error) return setError(data.error)
    onDone()
  }

  return (
    <form className="ad-card glass ad-form" onSubmit={submit}>
      <button type="button" className="ad-back" onClick={onDone}><Icon name="chevron" size={16} /> Kembali</button>
      <h1 className="ad-title">Ubah {akun.nama}</h1>
      <p className="ad-muted">{ROLE_LABEL[akun.role]}. Untuk mengganti kata sandi gunakan "Reset sandi" di daftar akun.</p>
      <label>Nama lengkap<input value={nama} onChange={(e) => setNama(e.target.value)} /></label>
      <label>Nama pengguna<input value={username} onChange={(e) => setUsername(e.target.value)} autoCapitalize="none" autoCorrect="off" spellCheck={false} /></label>
      <label>Nomor HP<input value={hp} onChange={(e) => setHp(e.target.value)} inputMode="tel" /></label>
      <label>Masa berlaku<input type="date" value={berlaku} onChange={(e) => setBerlaku(e.target.value)} /></label>
      <fieldset className="ad-scope">
        <legend>Wilayah</legend>
        <ScopePicker role={akun.role} value={scope} onChange={setScope} desa={desa} actor={actor} />
      </fieldset>
      {error && <p className="ad-error" role="alert">{error}</p>}
      <div className="ad-actions">
        <button className="ad-primary" type="submit">Simpan</button>
        <button className="ad-secondary" type="button" onClick={onDone}>Batal</button>
      </div>
    </form>
  )
}

type Jejak = { ts: string; aksi: string; target_jenis: string }
export function Aktivitas({ akun, onBack }: { akun?: User; onBack?: () => void }) {
  const [rows, setRows] = useState<Jejak[] | null>(null)
  useEffect(() => {
    api<{ rows: Jejak[] }>("GET", akun ? `/api/akun/${akun.id}/aktivitas` : "/api/aktivitas-saya").then(({ data }) => setRows(data.rows ?? []))
  }, [akun])
  return (
    <section className={akun ? "ad-card glass" : ""}>
      {onBack && <button type="button" className="ad-back" onClick={onBack}><Icon name="chevron" size={16} /> Kembali</button>}
      <h2 className="ad-title">{akun ? `Aktivitas ${akun.nama}` : "Aktivitas saya"}</h2>
      {!rows ? <p className="ad-muted">Memuat…</p> : rows.length === 0 ? <p className="ad-empty">Belum ada aktivitas tercatat.</p> : (
        <ul className="ad-list">
          {rows.map((r, i) => (
            <li key={i} className="ad-user"><div><strong>{aksiLabel(r.aksi)}</strong><small>{waktuRelatif(r.ts)}</small></div></li>
          ))}
        </ul>
      )}
    </section>
  )
}
