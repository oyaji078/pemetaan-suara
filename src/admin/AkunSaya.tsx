import { useCallback, useEffect, useState } from "react"
import { api } from "../api"
import { ROLE_LABEL, logout, type User } from "../store"
import { Aktivitas } from "./Akun"
import DuaFaktor from "./DuaFaktor"
import GantiSandi from "./GantiSandi"
import { goto, useMyDesa, waktuRelatif, wilayahText } from "./shared"

type Sesi = { id: string; dibuat: number; terakhir: number; ua: string; ip: string; ini: boolean }

/** Nama perangkat yang ramah dari User-Agent. */
const perangkat = (ua: string) => {
  const os = /iPhone|iPad/.test(ua) ? "iPhone/iPad" : /Android/.test(ua) ? "Android" : /Windows/.test(ua) ? "Windows" : /Mac OS/.test(ua) ? "Mac" : /Linux/.test(ua) ? "Linux" : "Perangkat"
  const br = /Edg\//.test(ua) ? "Edge" : /Chrome\//.test(ua) ? "Chrome" : /Firefox\//.test(ua) ? "Firefox" : /Safari\//.test(ua) ? "Safari" : "peramban"
  return `${br} di ${os}`
}

export default function AkunSaya({ user }: { user: User }) {
  const desa = useMyDesa(user)
  const [sesi, setSesi] = useState<Sesi[] | null>(null)
  const [pesan, setPesan] = useState<string | null>(null)
  const muat = useCallback(() => api<{ rows: Sesi[] }>("GET", "/api/sesi").then(({ data }) => setSesi(data.rows ?? [])), [])
  useEffect(() => void muat(), [muat])

  const keluarkan = async (s: Sesi) => {
    await api("DELETE", `/api/sesi/${s.id}`)
    muat()
  }
  const keluarLain = async () => {
    const { data } = await api("POST", "/api/sesi/keluar-lain", {})
    setPesan(data.error ?? "Semua perangkat lain sudah keluar.")
    muat()
  }

  return (
    <>
      <h1 className="ad-title">Akun saya</h1>
      <section className="ad-card glass">
        <dl className="ad-kred-single">
          <div><dt>Nama</dt><dd>{user.nama}</dd></div>
          <div><dt>Nama pengguna</dt><dd className="mono">{user.username}</dd></div>
          <div><dt>Peran</dt><dd>{ROLE_LABEL[user.role]}</dd></div>
          <div><dt>Wilayah</dt><dd>{desa ? wilayahText(user.scope, desa, 4) : "…"}</dd></div>
          {user.expires_at && <div><dt>Berlaku sampai</dt><dd>{user.expires_at}</dd></div>}
        </dl>
      </section>

      <section className="ad-card glass">
        <h2 className="ad-title">Ganti kata sandi</h2>
        <GantiSandi username={user.username} />
      </section>

      <DuaFaktor />

      <section className="ad-card glass">
        <h2 className="ad-title">Perangkat yang sedang masuk</h2>
        {!sesi ? <p className="ad-muted">Memuat…</p> : (
          <ul className="ad-list">
            {sesi.map((s) => (
              <li key={s.id} className="ad-user">
                <div>
                  <strong>{perangkat(s.ua)} {s.ini && <span className="ad-chip ok">Perangkat ini</span>}</strong>
                  <small>Aktif {waktuRelatif(s.terakhir)} · masuk {waktuRelatif(s.dibuat)}</small>
                </div>
                {!s.ini && <button className="ad-secondary" onClick={() => keluarkan(s)}>Keluarkan</button>}
              </li>
            ))}
          </ul>
        )}
        {sesi && sesi.length > 1 && <button className="ad-secondary" onClick={keluarLain}>Keluar dari semua perangkat lain</button>}
        {pesan && <p className="ad-info" role="status">{pesan}</p>}
      </section>

      <Aktivitas />

      <button className="ad-secondary" onClick={async () => (await logout(), goto("#/masuk"))}>Keluar</button>
    </>
  )
}
