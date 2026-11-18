import { fmt, statsFor, type RegionFeature } from "../data"

// Ringkasan untuk wilayah yang sedang dipilih (tanpa pilihan = seluruh data).
export function Statistics({ region }: { region: RegionFeature | null }) {
  const stat = statsFor(region?.properties.code ?? "")
  return (
    <div className="summary glass">
      <div className="summary-main">
        <span>{region?.properties.name ?? "Seluruh wilayah"}</span>
        {stat ? (
          <strong>
            {fmt(stat.kk)} <small>KK</small>
          </strong>
        ) : (
          <strong className="empty">Belum ada data</strong>
        )}
        <em className="safe">DEMO · data simulasi</em>
      </div>
      {stat && (
        <dl className="summary-side">
          <div>
            <dt>Suara</dt>
            <dd>{fmt(stat.votes)}</dd>
          </div>
          <div>
            <dt>Capaian</dt>
            <dd>{stat.percent}%</dd>
          </div>
          <div>
            <dt>Desa/kel. berdata</dt>
            <dd>{stat.count}</dd>
          </div>
        </dl>
      )}
    </div>
  )
}
