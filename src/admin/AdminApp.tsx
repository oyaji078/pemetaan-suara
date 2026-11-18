import { useEffect } from "react"
import "./admin.css"
import { Icon, type IconName } from "../Icon"
import { ROLE_LABEL, currentUser, logout, useStore, type Role } from "../store"
import Login from "./Login"
import Home from "./Home"
import Users from "./Users"
import Votes from "./Votes"
import { goto } from "./shared"

type Page = "home" | "users" | "votes"
// Maksimal tiga menu per peran. Koordinator hanya punya satu halaman, jadi tanpa menu.
const MENU: Record<Role, { hash: string; label: string; icon: IconName; page: Page }[]> = {
  superadmin: [
    { hash: "#/panel", label: "Beranda", icon: "home", page: "home" },
    { hash: "#/panel/pengguna", label: "Pengguna", icon: "users", page: "users" },
    { hash: "#/panel/data", label: "Data Suara", icon: "edit", page: "votes" },
  ],
  admin: [
    { hash: "#/panel", label: "Beranda", icon: "home", page: "home" },
    { hash: "#/panel/pengguna", label: "Koordinator", icon: "users", page: "users" },
    { hash: "#/panel/data", label: "Data Suara", icon: "edit", page: "votes" },
  ],
  koordinator: [{ hash: "#/panel", label: "Desa Saya", icon: "edit", page: "votes" }],
}

export default function AdminApp({ hash }: { hash: string }) {
  const user = currentUser(useStore())

  useEffect(() => {
    if (!user && hash !== "#/masuk") goto("#/masuk")
    if (user && hash === "#/masuk") goto("#/panel")
  }, [user, hash])

  if (!user) return <Login />

  const menu = MENU[user.role]
  const current = menu.find((m) => m.hash === hash) ?? menu[0] // alamat yang tidak dikenal/tidak boleh → halaman awal
  const view =
    current.page === "home" ? <Home user={user} /> : current.page === "users" ? <Users user={user} /> : <Votes user={user} />

  return (
    <div className="ad-shell">
      <header className="ad-top glass">
        <a className="ad-brand" href="#/panel" aria-label="Panel suarapeta">
          suarapeta<span>.</span>
        </a>
        <span className={`ad-role ad-role-${user.role}`}>{ROLE_LABEL[user.role]}</span>
        <span className="ad-name">{user.nama}</span>
        <a className="ad-link" href="#/">
          <Icon name="map" size={16} /> <span className="ad-long">Lihat&nbsp;</span>peta
        </a>
        <button
          className="ad-link"
          onClick={() => {
            logout()
            goto("#/masuk")
          }}
        >
          <Icon name="logout" size={16} /> Keluar
        </button>
      </header>

      {menu.length > 1 && (
        <nav className="ad-nav glass" aria-label="Menu">
          {menu.map((m) => (
            <a key={m.hash} href={m.hash} className={m === current ? "on" : ""} aria-current={m === current ? "page" : undefined}>
              <Icon name={m.icon} size={20} /> {m.label}
            </a>
          ))}
        </nav>
      )}

      <main className="ad-main">{view}</main>
    </div>
  )
}
