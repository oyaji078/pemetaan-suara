import { useEffect, useState } from "react"
import { Icon } from "../Icon"
import { STATUS_LABEL, fmt, levelLabel, statsFor, statusOf, type RegionFeature } from "../data"
import type { Ringkas } from "../../shared/kunjungan.ts"
import { sumRingkas } from "./Linimasa"
import { useStore } from "../store"

type Props = {
  path: RegionFeature[]
  loading?: boolean
  /** Ringkasan kunjungan/beasiswa per desa; hanya ada bila pengguna sudah masuk. */
  ringkas?: Map<string, Ringkas> | null
  onBack: () => void
}

// Desktop: kartu di kanan peta. Mobile: bottom sheet yang bisa dibuka/ditutup.
export function RegionDetail({ path, loading, ringkas, onBack }: Props) {
  const region = path.at(-1)?.properties
  const [open, setOpen] = useState(true)
  const { user, ready, fitur } = useStore()
  const tamu = ready && !user && !fitur.publik_peta // tertutup untuk pengunjung selama fiturnya mati
  useEffect(() => setOpen(true), [region?.code])

  if (!region) {
    return (
      // Saat wilayah awal masih dimuat: tetap memakan tempat, tapi tak terlihat, agar kartu
      // tidak tampak "membesar di tempat" saat data tiba (pergeseran tata letak/CLS).
      <article className="region-detail glass" style={loading ? { visibility: "hidden" } : undefined}>
        <p className="detail-hint">
          <Icon name="pin" size={16} /> Pilih wilayah pada peta untuk melihat detailnya.
        </p>
      </article>
    )
  }

  const stat = statsFor(region.code)
  const status = stat && statusOf(stat.percent)
  const parents = path.slice(0, -1).map((r) => r.properties.name)
  const visit = ringkas && region.level <= 4 ? sumRingkas(ringkas, region.code) : null

  return (
    <article className={`region-detail glass ${open ? "open" : ""}`}>
      <button className="detail-head" onClick={() => setOpen((v) => !v)} aria-expanded={open}>
        <span>
          <small>
            {levelLabel(region)} · kode {region.code}
          </small>
          <strong>{region.name}</strong>
        </span>
        <span className={`level-pill ${status ?? "kosong"}`}>
          {stat ? `${fmt(stat.total)} relawan · ${STATUS_LABEL[status!]}` : tamu ? "Perlu masuk" : "Belum ada data"}
        </span>
        <i className="detail-toggle">
          <Icon name="chevron" size={18} />
        </i>
      </button>

      <div className="detail-body">
        {parents.length > 0 && (
          <p className="detail-parents">
            <Icon name="pin" size={14} /> {parents.join(" / ")}
          </p>
        )}

        {stat ? (
          <>
            <dl className="detail-stats">
              <div>
                <dt>Total</dt>
                <dd>{fmt(stat.total)}</dd>
              </div>
              {region.level < 5 && (
                <div>
                  <dt>Desa/kel. berdata</dt>
                  <dd>{stat.count}</dd>
                </div>
              )}
            </dl>
            <p className="detail-note">
              Relawan yang sudah terdata
              {region.level < 4 && `, agregat dari ${stat.count} desa/kelurahan yang punya data`}. Status: {fmt(stat.percent)}% dari wilayah terbanyak di tingkat ini.
            </p>
          </>
        ) : (
          <p className="detail-note">
            {tamu ? (
              <>
                Jumlah relawan dan kunjungan hanya terlihat setelah <a href="#/masuk">masuk</a>.
              </>
            ) : region.level === 5 ? (
              "Belum ada relawan yang tercatat di RT/dusun ini."
            ) : (
              "Belum ada data statistik untuk wilayah ini."
            )}
          </p>
        )}

        {visit && (
          <>
            <dl className="detail-stats detail-visits">
              <div>
                <dt>Kunjungan</dt>
                <dd>{fmt(visit.kunjungan)}</dd>
              </div>
              <div>
                <dt>Terakhir</dt>
                <dd>{visit.terakhir ? new Date(visit.terakhir + "T00:00:00").toLocaleDateString("id-ID", { day: "numeric", month: "short" }) : "–"}</dd>
              </div>
              {user && (
                <div>
                  <dt>Penerima</dt>
                  <dd>{fmt(visit.penerima)}</dd>
                </div>
              )}
            </dl>
            <p className="detail-note">
              {visit.kunjungan ? "Wilayah ini sudah dikunjungi" : "Belum pernah dikunjungi"}
              {user && ` · ${fmt(visit.kontak)} kontak person`}
            </p>
          </>
        )}

        <button className="detail-back" onClick={onBack}>
          Kembali ke tingkat sebelumnya
        </button>
      </div>
    </article>
  )
}
