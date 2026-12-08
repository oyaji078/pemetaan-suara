import { useState, type ReactNode } from "react"
import { api } from "../api"
import { useStore } from "../store"
import type { JenisSaluran, TautanSaluran } from "../../shared/kontak-admin.ts"

const GAMBAR: Record<JenisSaluran | "pesan", ReactNode> = {
  pesan: <path d="M4 5h16v11H10l-6 4V5ZM8 10.5h.01M12 10.5h.01M16 10.5h.01" />,
  wa: <path d="m4 20 1.3-4.2A8 8 0 1 1 8.2 18.7L4 20ZM9 8.5c0 3.5 3 6.5 6.5 6.5l.8-1.6-2.1-1-1 .8c-1-.4-2-1.4-2.4-2.4l.8-1-1-2.1L9 8.5Z" />,
  telepon: <path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A15 15 0 0 1 3 6a2 2 0 0 1 2-2Z" />,
  instagram: <path d="M8 3h8a5 5 0 0 1 5 5v8a5 5 0 0 1-5 5H8a5 5 0 0 1-5-5V8a5 5 0 0 1 5-5ZM16 12a4 4 0 1 1-8 0 4 4 0 0 1 8 0ZM17 7h.01" />,
  facebook: <path d="M16 4h-2a4 4 0 0 0-4 4v13M7 12h8" />,
  tiktok: <path d="M13 4v11a4 4 0 1 1-4-4M13 4c.4 3 2.6 5 6 5.2" />,
  telegram: <path d="M21 4 3 11l6 2.5L11 20l3-4 5 3.5L21 4ZM9 13.5 21 4" />,
  email: <path d="M3 6h18v12H3V6Zm0 1 9 7 9-7" />,
  tautan: <path d="M10 14a4 4 0 0 0 6 .5l3-3a4 4 0 0 0-6-6l-1 1M14 10a4 4 0 0 0-6-.5l-3 3a4 4 0 0 0 6 6l1-1" />,
}
const Gambar = ({ nama }: { nama: JenisSaluran | "pesan" }) => (
  <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {GAMBAR[nama]}
  </svg>
)

/** Tombol pesan melayang di kanan bawah. `diPeta`: menempel pada panel peta supaya tidak menutupi kartu wilayah. */
export default function HubungiAdmin({ diPeta = false }: { diPeta?: boolean }) {
  const { fitur } = useStore()
  const [rows, setRows] = useState<TautanSaluran[] | null>(null)
  const [galat, setGalat] = useState<string | null>(null)
  if (!fitur.hubungi_admin) return null

  // diambil saat pertama dibuka saja
  const muat = () => {
    if (rows) return
    setGalat(null)
    api<{ rows: TautanSaluran[] }>("GET", "/api/publik/kontak-admin").then(({ data }) => (data.error ? setGalat(data.error) : setRows(data.rows)))
  }

  return (
    <div className={`hubungi ${diPeta ? "hubungi-peta" : ""}`}>
      <button type="button" className="hubungi-tombol" popoverTarget="hubungi-menu" onClick={muat} aria-label="Hubungi admin" title="Hubungi admin">
        <Gambar nama="pesan" />
      </button>
      {/* popover bawaan: tertutup dengan Escape atau ketukan di luar */}
      <div id="hubungi-menu" popover="auto" className="hubungi-menu">
        <strong>Hubungi admin</strong>
        {galat ? (
          <p role="alert">{galat}</p>
        ) : !rows ? (
          <p>Memuat…</p>
        ) : rows.length === 0 ? (
          <p>Belum ada saluran kontak.</p>
        ) : (
          <ul>
            {rows.map((r, i) => (
              <li key={i}>
                <a href={r.url} {...(r.url.startsWith("https:") ? { target: "_blank", rel: "noopener noreferrer" } : {})}>
                  <span className={`hubungi-ikon ${r.jenis}`}>
                    <Gambar nama={r.jenis} />
                  </span>
                  {r.nama}
                </a>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  )
}
