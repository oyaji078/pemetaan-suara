import { fmt } from "../data"
import { canManage, useStore, type User } from "../store"
import { unique, useMyDesa, goto } from "./shared"

export default function Home({ user }: { user: User }) {
  const { votes, users } = useStore()
  const desa = useMyDesa(user)

  if (desa === undefined) return <p className="ad-muted">Memuat…</p>
  if (desa === null) return <p className="ad-error">Daftar desa gagal dimuat. Muat ulang halaman.</p>

  const filled = desa.filter((d) => votes[d.code]).length
  const percent = desa.length ? Math.round((filled * 100) / desa.length) : 0
  const people = users.filter((u) => u.aktif && canManage(user, u))
  const area =
    user.role === "superadmin"
      ? "Seluruh Nusa Tenggara Barat"
      : unique(desa, "kab").map((k) => k.label).join(", ")

  return (
    <>
      <h1 className="ad-title">Halo, {user.nama}</h1>
      <p className="ad-muted">Wilayah Anda: {area}</p>

      <section className="ad-card glass">
        <h2>Data suara terisi</h2>
        <p className="ad-big">
          {fmt(filled)} <small>dari {fmt(desa.length)} desa/kelurahan</small>
        </p>
        <div className="ad-bar" role="progressbar" aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100}>
          <i style={{ width: `${percent}%` }} />
        </div>
        <p className="ad-muted">{percent}% selesai</p>
        <button className="ad-primary" onClick={() => goto("#/panel/data")}>
          {filled < desa.length ? "Isi data suara" : "Lihat data suara"}
        </button>
      </section>

      {user.role !== "koordinator" && (
        <section className="ad-card glass">
          <h2>{user.role === "superadmin" ? "Pengguna aktif" : "Koordinator aktif"}</h2>
          <p className="ad-big">{people.length}</p>
          <button className="ad-secondary" onClick={() => goto("#/panel/pengguna")}>
            {people.length ? "Kelola" : user.role === "superadmin" ? "Tambah pengguna" : "Tambah koordinator"}
          </button>
        </section>
      )}
    </>
  )
}
