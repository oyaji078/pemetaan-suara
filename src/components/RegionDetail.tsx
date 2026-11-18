import { useEffect, useState } from "react"
import { Icon } from "../Icon"
import { STATUS_LABEL, fmt, levelLabel, statsFor, statusOf, type RegionFeature } from "../data"

type Props = {
  path: RegionFeature[]
  loading?: boolean
  onBack: () => void
}

// Desktop: kartu di kanan peta. Mobile: bottom sheet yang bisa dibuka/ditutup.
export function RegionDetail({ path, loading, onBack }: Props) {
  const region = path.at(-1)?.properties
  const [open, setOpen] = useState(true)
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
          {stat ? `${stat.percent}% · ${STATUS_LABEL[status!]}` : "Belum ada data"}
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
                <dt>Capaian</dt>
                <dd>{stat.percent}%</dd>
              </div>
              <div>
                <dt>Kepala keluarga</dt>
                <dd>{fmt(stat.kk)}</dd>
              </div>
              <div>
                <dt>Suara</dt>
                <dd>{fmt(stat.votes)}</dd>
              </div>
            </dl>
            <p className="detail-note">
              DEMO · data simulasi
              {region.level < 4 &&`, agregat dari ${stat.count} desa/kelurahan yang punya data`}.
            </p>
          </>
        ) : (
          <p className="detail-note">
            {region.level === 5
              ? "Data suara dicatat per desa/kelurahan, belum per SLS."
              : "Belum ada data statistik untuk wilayah ini."}
          </p>
        )}

        <button className="detail-back" onClick={onBack}>
          Kembali ke tingkat sebelumnya
        </button>
      </div>
    </article>
  )
}
