import type { Map as LeafletMap } from "leaflet"
import { Icon } from "../Icon"
import { BINS, NEUTRAL_COLOR, SELECTED_COLOR } from "../data"

type Props = {
  map: LeafletMap | null
  onReset: () => void
  legendOpen: boolean
  onToggleLegend: () => void
}

export function MapControls({ map, onReset, legendOpen, onToggleLegend }: Props) {
  return (
    <>
      <div className="map-actions glass">
        <button aria-label="Perbesar" onClick={() => map?.zoomIn()}>
          +
        </button>
        <button aria-label="Perkecil" onClick={() => map?.zoomOut()}>
          −
        </button>
        <button aria-label="Pusatkan ke wilayah aktif" title="Pusatkan ke wilayah aktif" onClick={onReset}>
          <Icon name="compass" size={18} />
        </button>
        <button
          aria-label={legendOpen ? "Tutup legenda" : "Buka legenda"}
          aria-pressed={legendOpen}
          title="Legenda"
          className={legendOpen ? "on" : ""}
          onClick={onToggleLegend}
        >
          <Icon name="layers" size={18} />
        </button>
      </div>

      {legendOpen && (
        <div className="legend glass">
          <strong>Jumlah pendukung</strong>
          <small>dibanding wilayah terbanyak</small>
          {BINS.map((bin) => (
            <span key={bin.label}>
              <i style={{ background: bin.color }} /> {bin.label}
            </span>
          ))}
          <span>
            <i style={{ background: NEUTRAL_COLOR, opacity: 0.5 }} /> Belum ada data
          </span>
          <span>
            <i style={{ background: SELECTED_COLOR }} /> Wilayah terpilih
          </span>
        </div>
      )}
    </>
  )
}
