import { Suspense, lazy, useEffect, useState } from "react"
import "./admin.css"
import { Icon, type IconName } from "../Icon"
import { ROLE_LABEL, can, currentUser, logout, useStore, type Role, type User } from "../store"
import Akun from "./Akun"
import AntreanKtp from "./AntreanKtp"
import Ekspor from "./Ekspor"
import Fitur from "./Fitur"
import AkunSaya from "./AkunSaya"
import BankData from "./BankData"
import Bantuan from "./Bantuan"
import GantiSandi from "./GantiSandi"
import Home from "./Home"
import HomeDesa from "./HomeDesa"
import HomeKecamatan from "./HomeKecamatan"
import Laporan from "./Laporan"
import Kunjungan from "./Kunjungan"
import Log from "./Log"
import Login from "./Login"
import Penerima from "./Penerima"
import PerluDiperiksa from "./PerluDiperiksa"
import Pengaturan from "./Pengaturan"
import { goto } from "./shared"

const PetaApp = lazy(() => import("../PetaApp"))

type Page = "home" | "peta" | "periksa" | "bank" | "antrean" | "laporan" | "akun" | "log" | "orang" | "ekspor" | "bantuan" | "pengaturan" | "fitur" | "penerima" | "kunjungan" | "saya"
type Item = { hash: string; label: string; short?: string; icon: IconName; page: Page; group: string }
const BERANDA: Item = { hash: "#/panel", label: "Beranda", icon: "home", page: "home", group: "Ringkasan" }
const PETA: Item = { hash: "#/panel/peta", label: "Peta", icon: "map", page: "peta", group: "Ringkasan" }
const PENERIMA: Item = { hash: "#/panel/penerima", label: "Penerima beasiswa", short: "Beasiswa", icon: "graduation", page: "penerima", group: "Data" }
const ORANG: Item = { hash: "#/panel/orang", label: "Relawan", icon: "users", page: "orang", group: "Data" }
const KUNJUNGAN: Item = { hash: "#/panel/kunjungan", label: "Kunjungan", icon: "calendar", page: "kunjungan", group: "Data" }
const EKSPOR: Item = { hash: "#/panel/ekspor", label: "Ekspor data", icon: "upload", page: "ekspor", group: "Data" }
const AKUN: Item = { hash: "#/panel/akun", label: "Akun & peran", icon: "settings", page: "akun", group: "Administrasi" }
const LOG: Item = { hash: "#/panel/log", label: "Log aktivitas", icon: "history", page: "log", group: "Administrasi" }
const PENGATURAN: Item = { hash: "#/panel/pengaturan", label: "Master data", icon: "layers", page: "pengaturan", group: "Administrasi" }
const FITUR: Item = { hash: "#/panel/fitur", label: "Fitur", icon: "settings", page: "fitur", group: "Administrasi" }
const LAPORAN: Item = { hash: "#/panel/laporan", label: "Laporan", icon: "activity", page: "laporan", group: "Ringkasan" }
const ANTREAN: Item = { hash: "#/panel/antrean", label: "Antrean KTP", icon: "camera", page: "antrean", group: "Data" }
const BANK: Item = { hash: "#/panel/bank", label: "Bank Data", icon: "doc", page: "bank", group: "Data" }
const PERIKSA: Item = { hash: "#/panel/periksa", label: "Perlu diperiksa", icon: "check", page: "periksa", group: "Data" }
const BANTUAN: Item = { hash: "#/panel/bantuan", label: "Bantuan", icon: "doc", page: "bantuan", group: "Akun saya" }
const SAYA: Item = { hash: "#/panel/saya", label: "Akun saya", icon: "edit", page: "saya", group: "Akun saya" }

// Empat item pertama jadi tab bawah di ponsel; sisanya masuk "Menu lain". "Akun saya" ada untuk semua peran.
const MENU: Record<Role, Item[]> = {
  superadmin: [BERANDA, PENERIMA, ORANG, KUNJUNGAN, PETA, PERIKSA, BANK, ANTREAN, LAPORAN, EKSPOR, AKUN, LOG, PENGATURAN, FITUR, SAYA, BANTUAN],
  admin: [BERANDA, PENERIMA, ORANG, KUNJUNGAN, PETA, PERIKSA, BANK, ANTREAN, LAPORAN, EKSPOR, AKUN, LOG, SAYA, BANTUAN],
  koor_kec: [{ ...BERANDA, label: "Kecamatan saya", short: "Kecamatan" }, PENERIMA, ORANG, KUNJUNGAN, PETA, PERIKSA, BANK, ANTREAN, LAPORAN, EKSPOR, AKUN, SAYA, BANTUAN],
  koor_desa: [{ ...BERANDA, label: "Desa saya" }, PENERIMA, ORANG, KUNJUNGAN, PETA, PERIKSA, BANK, ANTREAN, EKSPOR, SAYA, BANTUAN],
  pengamat: [BERANDA, PENERIMA, ORANG, KUNJUNGAN, PETA, BANK, SAYA, BANTUAN],
  pimpinan: [{ ...LAPORAN, hash: "#/panel" }, SAYA, BANTUAN],
}
const TAB = 4 // jumlah tab bawah sebelum "Menu lain" (hanya ponsel/tablet; layar lebar memakai sidebar)
const IDLE_MS = 30 * 60_000
const WARN_MS = 60_000

/** Keluar otomatis setelah 30 menit tanpa aktivitas, dengan peringatan 1 menit sebelumnya. Mengembalikan detik tersisa saat peringatan. */
function useIdleLogout(aktif: boolean) {
  const [sisa, setSisa] = useState<number | null>(null)
  useEffect(() => {
    if (!aktif) return
    let last = Date.now()
    const tandai = () => {
      if (Date.now() - last < IDLE_MS - WARN_MS) last = Date.now() // setelah peringatan tampil, hanya tombol "Tetap masuk" yang memperpanjang
    }
    const events = ["pointerdown", "keydown", "scroll"] as const
    events.forEach((e) => window.addEventListener(e, tandai, { passive: true }))
    const t = setInterval(async () => {
      const idle = Date.now() - last
      if (idle >= IDLE_MS) {
        await logout()
        goto("#/masuk")
      } else setSisa(idle >= IDLE_MS - WARN_MS ? Math.ceil((IDLE_MS - idle) / 1000) : null)
    }, 1000)
    const lanjut = () => ((last = Date.now()), setSisa(null))
    window.addEventListener("suarapeta:lanjut", lanjut)
    return () => {
      events.forEach((e) => window.removeEventListener(e, tandai))
      window.removeEventListener("suarapeta:lanjut", lanjut)
      clearInterval(t)
    }
  }, [aktif])
  return sisa
}

export default function AdminApp({ hash }: { hash: string }) {
  const store = useStore()
  const user = currentUser(store)
  const [lainnya, setLainnya] = useState(false)
  const [ulang, setUlang] = useState(0) // klik menu yang sedang aktif = kembali ke daftarnya
  const [ringkas, setRingkas] = useState(() => localStorage.getItem("jejak-suara:sidebar") === "ringkas")
  const sisa = useIdleLogout(!!user)

  useEffect(() => {
    if (!store.ready) return // tunggu server menjawab siapa yang sedang masuk
    if (!user && hash !== "#/masuk") goto("#/masuk")
    if (user && hash === "#/masuk") goto("#/panel")
  }, [store.ready, user, hash])
  useEffect(() => setLainnya(false), [hash])
  useEffect(() => localStorage.setItem("jejak-suara:sidebar", ringkas ? "ringkas" : "penuh"), [ringkas])

  if (!store.ready) return <p className="ad-muted" style={{ padding: 24 }}>Memuat…</p>
  if (!user) return <Login />

  // Sandi sementara dari atasan: wajib diganti sebelum apa pun.
  if (user.must_change)
    return (
      <main className="ad-login">
        <div className="ad-card glass">
          <h1>Ganti kata sandi</h1>
          <p className="ad-info">Halo {user.nama}. Kata sandi Anda masih sementara. Buat kata sandi baru yang hanya Anda yang tahu, lalu Anda bisa memakai aplikasi.</p>
          <GantiSandi username={user.username} forced />
          <button className="ad-linkbtn" onClick={async () => (await logout(), goto("#/masuk"))}>Keluar</button>
        </div>
      </main>
    )

  const menu = MENU[user.role].filter((m) => m.page !== "bank" || store.fitur.bank_data).filter((m) => m.page !== "antrean" || (can(user, "tulis") && store.fitur.antrean_ktp)).filter((m) => m.page !== "laporan" || user.role === "pimpinan" || (can(user, "laporan.lihat") && store.fitur.laporan)).filter((m) => m.page !== "periksa" || (can(user, "tulis") && store.fitur.perlu_diperiksa)).filter((m) => m.page !== "akun" || can(user, "akun.kelola")).filter((m) => m.page !== "pengaturan" || can(user, "pengaturan")).filter((m) => m.page !== "ekspor" || can(user, "ekspor.langsung") || can(user, "ekspor.ajukan") || can(user, "ekspor.setujui")).filter((m) => m.page !== "log" || can(user, "log.lihat") || user.role === "superadmin")
  const current = menu.find((m) => hash === m.hash || (m.hash !== "#/panel" && hash.startsWith(m.hash + "/"))) ?? menu[0] // alamat yang tidak dikenal/tidak boleh → halaman awal
  const view = (page: Page, u: User) =>
    page === "home" ? (u.role === "koor_kec" ? <HomeKecamatan user={u} /> : u.role === "koor_desa" ? <HomeDesa user={u} /> : <Home user={u} />) : page === "peta" ? <><h1 className="ad-title">Peta</h1><Suspense fallback={<p className="ad-muted">Memuat peta…</p>}><PetaApp dalamPanel /></Suspense></> : page === "laporan" ? <Laporan user={u} /> : page === "antrean" ? <AntreanKtp user={u} /> : page === "bank" ? <BankData user={u} /> : page === "periksa" ? <PerluDiperiksa user={u} /> : page === "akun" ? <Akun user={u} /> : page === "log" ? <Log user={u} /> : page === "saya" ? <AkunSaya user={u} /> : page === "pengaturan" ? <Pengaturan /> : page === "fitur" ? <Fitur /> : page === "ekspor" ? <Ekspor user={u} /> : page === "bantuan" ? <Bantuan user={u} /> : page === "penerima" ? <Penerima user={u} /> : page === "kunjungan" ? <Kunjungan user={u} /> : <Penerima user={u} jenis="pendukung" />
  const tabs = menu.length > TAB + 1 ? menu.slice(0, TAB) : menu
  const sisaMenu = menu.slice(tabs.length)
  const lainAktif = sisaMenu.includes(current)
  const keluar = async () => (await logout(), goto("#/masuk"))
  const grup = [...new Set(menu.map((m) => m.group))]
  const pilih = (tujuan: string) => () => {
    setLainnya(false)
    if (location.hash === tujuan) setUlang((n) => n + 1)
  }

  return (
    <div className={`ad-app ${ringkas ? "ad-side-collapsed" : ""}`}>
      {/* Layar lebar: sidebar dengan seluruh menu, dikelompokkan. */}
      <aside className="ad-side" aria-label="Navigasi utama">
        <button className="ad-brand ad-brand-toggle" onClick={() => setRingkas(!ringkas)} aria-expanded={!ringkas} title={ringkas ? "Tampilkan sidebar" : "Sembunyikan sidebar"}>
          <span className="ad-brand-mark"><Icon name="paw" size={20} /></span><span className="ad-brand-copy">jejak<strong>suara</strong></span>
        </button>
        <nav className="ad-side-nav" aria-label="Menu">
          {grup.map((g) => (
            <div key={g} style={{ display: "contents" }}>
              <span className="ad-sep">{g}</span>
              {menu.filter((m) => m.group === g).map((m) => (
                <a key={m.hash} href={m.hash} onClick={pilih(m.hash)} className={m === current ? "on" : ""} aria-current={m === current ? "page" : undefined}>
                  <Icon name={m.icon} size={18} /> <span className="ad-nav-label">{m.label}</span>
                </a>
              ))}
            </div>
          ))}
        </nav>
        <div className="ad-side-user">
          <strong>{user.nama}</strong>
          <span className={`ad-role ad-role-${user.role}`}>{ROLE_LABEL[user.role]}</span>
          <div className="ad-sidebtns">
            <a href="#/" title="Halaman depan"><Icon name="home" size={16} /> Situs</a>
            <button onClick={keluar}><Icon name="logout" size={16} /> Keluar</button>
          </div>
        </div>
      </aside>

      {/* Ponsel/tablet: bilah atas + tab bawah; menu lainnya muncul sebagai kisi ikon bertulisan. */}
      <header className="ad-top">
        <a className="ad-brand" href="#/panel" aria-label="Beranda panel Jejak Suara"><span className="ad-brand-mark"><Icon name="paw" size={18} /></span><span className="ad-brand-copy">jejak<strong>suara</strong></span></a>
        <span className={`ad-role ad-role-${user.role}`}>{ROLE_LABEL[user.role]}</span>
        <span className="ad-grow" />
        <a className="ad-iconbtn" href="#/" aria-label="Lihat peta"><Icon name="map" size={18} /></a>
        <button className="ad-iconbtn" aria-label="Keluar" onClick={keluar}><Icon name="logout" size={18} /></button>
      </header>
      {lainnya && <button className="ad-scrim" aria-label="Tutup menu" onClick={() => setLainnya(false)} />}
      {lainnya && (
        <div className="ad-sheet" role="menu" aria-label="Menu lainnya">
          {sisaMenu.map((m) => (
            <a key={m.hash} role="menuitem" href={m.hash} onClick={pilih(m.hash)} className={m === current ? "on" : ""}>
              <Icon name={m.icon} size={22} /> {m.label}
            </a>
          ))}
        </div>
      )}
      <nav className="ad-tabbar" aria-label="Menu">
        {tabs.map((m) => (
          <a key={m.hash} href={m.hash} onClick={pilih(m.hash)} className={m === current ? "on" : ""} aria-current={m === current ? "page" : undefined}>
            <Icon name={m.icon} size={20} /> {m.short ?? m.label}
          </a>
        ))}
        {sisaMenu.length > 0 && (
          <button type="button" className={lainAktif || lainnya ? "on" : ""} onClick={() => setLainnya(!lainnya)} aria-expanded={lainnya} aria-haspopup="menu">
            <Icon name="menu" size={20} /> Menu lain
          </button>
        )}
      </nav>

      <div className="ad-content">
        {/* key: Penerima dan Relawan memakai komponen yang sama; tanpa ini formulir yang terbuka ikut pindah menu. */}
        <main className="ad-main" key={`${hash}:${ulang}`}>{view(current.page, user)}</main>
      </div>

      {sisa !== null && (
        <div className="ad-idle" role="alertdialog" aria-labelledby="idle-t">
          <div className="ad-card glass">
            <h2 id="idle-t">Masih di sana?</h2>
            <p>Anda akan keluar otomatis dalam {sisa} detik karena lama tidak aktif.</p>
            <button className="ad-primary" autoFocus onClick={() => window.dispatchEvent(new Event("suarapeta:lanjut"))}>Tetap masuk</button>
          </div>
        </div>
      )}
    </div>
  )
}
