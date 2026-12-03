import { fmt, statsFor, type RegionFeature } from "../data"
import { useStore } from "../store"

// Ringkasan untuk wilayah yang sedang dipilih (tanpa pilihan = seluruh data).
export function Statistics({ region }: { region: RegionFeature | null }) {
  const { user, ready, fitur } = useStore()
  const stat = statsFor(region?.properties.code ?? "")
  return (
    <div className="summary glass">
      <div className="summary-main">
        <span>{region?.properties.name ?? "Seluruh wilayah"}</span>
        {stat ? (
          <strong>
            {fmt(stat.total)} <small>relawan</small>
          </strong>
        ) : ready && !user && !fitur.publik_peta ? (
          // Hitungan relawan hanya untuk yang sudah masuk: jangan sampai tampak seperti datanya kosong.
          <strong className="empty">
            <a href="#/masuk">Masuk untuk melihat data</a>
          </strong>
        ) : (
          <strong className="empty">Belum ada data</strong>
        )}
        {stat && <em className="safe">Relawan terdata</em>}
      </div>
      {stat && region?.properties.level !== 5 && (
        <dl className="summary-side">
          <div>
            <dt>Desa/kel. berdata</dt>
            <dd>{stat.count}</dd>
          </div>
        </dl>
      )}
    </div>
  )
}
