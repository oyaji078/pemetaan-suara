import { useCallback, useEffect, useState } from "react"
import { api } from "../api"
import { refresh } from "../store"
import { waktuRelatif } from "./shared"
import { Badge, useConfirm } from "./ui"

type Baris = { kode: string; nama: string; ket: string; aktif: boolean; diubah: string; oleh: string }

/** Nyalakan/matikan fitur untuk semua akun (Superadmin). Server menolak permintaan ke fitur yang mati. */
export default function Fitur() {
  const [rows, setRows] = useState<Baris[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const { tanya, dialog } = useConfirm()
  const muat = useCallback(() => api<{ rows: Baris[] }>("GET", "/api/fitur").then(({ data }) => (data.error ? setError(data.error) : setRows(data.rows ?? []))), [])
  useEffect(() => void muat(), [muat])

  const ubah = async (f: Baris, aktif: boolean) => {
    const { data } = await api("PUT", `/api/fitur/${f.kode}`, { aktif })
    setError(data.error ?? null)
    await muat()
    refresh() // tombol di halaman lain ikut menyesuaikan
  }

  return (
    <>
      <div className="ad-head">
        <h1 className="ad-title">Fitur</h1>
      </div>
      <p className="ad-muted">Berlaku untuk semua akun. Mematikan fitur tidak menghapus data yang sudah masuk.</p>
      {error && <p className="ad-error" role="alert">{error}</p>}
      {!rows ? (
        !error && <p className="ad-muted">Memuat…</p>
      ) : (
        rows.map((f) => (
          <section className="ad-card" key={f.kode}>
            <div className="ad-head">
              <h2>{f.nama} <Badge tone={f.aktif ? "green" : undefined}>{f.aktif ? "Menyala" : "Mati"}</Badge></h2>
              <button
                className={f.aktif ? "ad-secondary" : "ad-primary"}
                aria-label={`${f.aktif ? "Matikan" : "Nyalakan"} fitur ${f.nama}`}
                onClick={() => (f.aktif ? tanya(`Matikan ${f.nama}?`, "Semua akun tidak bisa memakainya sampai dinyalakan lagi.", "Matikan", () => ubah(f, false), true) : ubah(f, true))}
              >
                {f.aktif ? "Matikan" : "Nyalakan"}
              </button>
            </div>
            <p>{f.ket}</p>
            {f.diubah && <small className="ad-muted">Terakhir diubah {waktuRelatif(f.diubah)} oleh {f.oleh}</small>}
          </section>
        ))
      )}
      {dialog}
    </>
  )
}
