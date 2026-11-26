import { useState } from "react"
import { Icon } from "../Icon"
import { downloadRows } from "../xlsxio"

export type Kred = { nama: string; username: string; sandi: string; wilayah: string }

const baris = (rows: Kred[]) => rows.map((r) => `${r.username}\t${r.sandi}`).join("\n")

/**
 * Kredensial akun baru/reset. Kata sandi hanya ada di layar ini (server hanya menyimpan hash-nya), jadi disediakan
 * Salin, Cetak, dan (banyak akun) Unduh .xlsx. `.ad-print` adalah satu-satunya bagian yang ikut tercetak.
 */
export default function Kredensial({ rows, judul, catatan }: { rows: Kred[]; judul: string; catatan?: string }) {
  const [disalin, setDisalin] = useState(false)
  const salin = async () => {
    try {
      await navigator.clipboard.writeText(baris(rows))
      setDisalin(true)
      setTimeout(() => setDisalin(false), 2500)
    } catch {
      window.prompt("Salin kredensial ini:", baris(rows))
    }
  }
  const single = rows.length === 1

  return (
    <section className="ad-card glass ad-kred">
      <div className="ad-print">
        <h2>{judul}</h2>
        <p className="ad-warn">
          Catat sekarang: kata sandi <b>hanya tampil sekali</b> dan tidak bisa dilihat lagi. Pemilik akun <b>wajib menggantinya</b> saat masuk pertama. Bila hilang, atasan bisa membuat kata sandi sementara baru.
        </p>
        {single ? (
          <dl className="ad-kred-single">
            <div><dt>Nama</dt><dd>{rows[0].nama}</dd></div>
            <div><dt>Wilayah</dt><dd>{rows[0].wilayah}</dd></div>
            <div><dt>Nama pengguna</dt><dd className="mono">{rows[0].username}</dd></div>
            <div><dt>Kata sandi sementara</dt><dd className="mono big">{rows[0].sandi}</dd></div>
          </dl>
        ) : (
          <div className="ad-tablewrap">
            <table className="ad-table">
              <thead>
                <tr><th scope="col">Wilayah</th><th scope="col">Nama pengguna</th><th scope="col">Kata sandi sementara</th></tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.username}><th scope="row">{r.wilayah}</th><td className="mono">{r.username}</td><td className="mono">{r.sandi}</td></tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {catatan && <p className="ad-muted">{catatan}</p>}
      </div>
      <div className="ad-actions">
        <button className="ad-primary" type="button" onClick={salin}>
          <Icon name="check" size={16} /> {disalin ? "Tersalin" : "Salin"}
        </button>
        <button className="ad-secondary" type="button" onClick={() => window.print()}>Cetak</button>
        {!single && (
          <button className="ad-secondary" type="button" onClick={() => downloadRows("akun-baru.xlsx", [["Wilayah", "Nama pengguna", "Kata sandi sementara"], ...rows.map((r) => [r.wilayah, r.username, r.sandi])])}>
            <Icon name="upload" size={16} /> Unduh .xlsx
          </button>
        )}
      </div>
    </section>
  )
}
