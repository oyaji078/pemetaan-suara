import type { ReactNode } from "react"
import { Icon } from "../Icon"
import { useStore } from "../store"

/** Bilah atas yang sama di peta dan halaman beasiswa; menu yang sedang dibuka disorot. */
export default function BilahUtama({ aktif, awal, tengah }: { aktif: "peta" | "beasiswa"; awal?: ReactNode; tengah?: ReactNode }) {
  const { user, fitur } = useStore()
  return (
    <header className="topbar">
      {awal}
      <a className="brand" href="#/" aria-label="Jejak Suara, beranda peta">
        <span className="brand-mark">
          <Icon name="paw" size={22} />
        </span>
        <span>
          jejak<span className="brand-dot">suara</span>
        </span>
      </a>
      {tengah}
      {(fitur.halaman_publik || aktif === "beasiswa") && (
        <nav className="tab-utama" aria-label="Menu utama">
          <a href="#/" aria-current={aktif === "peta" ? "page" : undefined}>
            <Icon name="map" size={18} /> <span>Peta</span>
          </a>
          <a href="#/beasiswa" aria-current={aktif === "beasiswa" ? "page" : undefined}>
            <Icon name="graduation" size={18} /> <span><em>Penerima </em>beasiswa</span>
          </a>
        </nav>
      )}
      <a className="login-link" href={user ? "#/panel" : "#/masuk"}>
        <Icon name={user ? "home" : "users"} size={17} /> {user ? "Panel" : "Masuk"}
      </a>
    </header>
  )
}
