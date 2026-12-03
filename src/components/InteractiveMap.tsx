import { useCallback, useEffect, useRef, useState, type ReactNode } from "react"
import L, { type LatLng, type Map as LeafletMap } from "leaflet"
import { LayerGroup, LayersControl, MapContainer, Popup, ScaleControl, TileLayer, useMapEvents } from "react-leaflet"
import "leaflet/dist/leaflet.css"
import { fmt, levelLabel, statsFor, type RegionFeature } from "../data"
import { RegionBoundaryLayer } from "./RegionBoundaryLayer"
import { useStore } from "../store"
import { MapControls } from "./MapControls"
import { VisitedLayer, sumRingkas } from "./Linimasa"
import type { Ringkas } from "../../shared/kunjungan.ts"

// Tampilan awal = batas Kecamatan Selong (START_PATH di PetaApp.tsx), supaya tile peta langsung
// diminta pada zoom akhir tanpa menunggu GeoJSON. Ubah bersamaan dengan START_PATH.
const START_BOUNDS: L.LatLngBoundsExpression = [
  [-8.6889, 116.5071],
  [-8.63, 116.5647],
]

// Sisakan ruang untuk toolbar di atas dan (di layar lebar) kartu detail di kanan.
const fitPadding = (wide: boolean): L.FitBoundsOptions => ({
  animate: false,
  paddingTopLeft: [24, 100],
  paddingBottomRight: [wide ? 330 : 24, 30],
})

export type MapPopup = { feature: RegionFeature; at: LatLng }

type Props = {
  features: RegionFeature[] // polygon yang ditampilkan
  container: RegionFeature | null // batas induk sebagai referensi
  focus: RegionFeature[] // wilayah yang di-zoom
  selectedCode: string | null
  dimmed: Set<string>
  popup: MapPopup | null
  onClosePopup: (closed: MapPopup) => void
  onSelect: (feature: RegionFeature, at: LatLng) => void
  /** Ringkasan kunjungan per desa (pengguna masuk): menyalakan lapisan "Daerah dikunjungi". */
  ringkas?: Map<string, Ringkas> | null
  /** Lapisan tambahan di dalam peta (mis. rute linimasa). */
  overlays?: ReactNode
}

const SATELIT = "Citra satelit (Esri)"

function PetaDasar({ onChange }: { onChange: (satelit: boolean) => void }) {
  useMapEvents({ baselayerchange: (e) => onChange(e.name === SATELIT) })
  return null
}

export function InteractiveMap(props: Props) {
  const [satelit, setSatelit] = useState(false)
  const { user } = useStore()
  const { focus, popup } = props
  const [map, setMap] = useState<LeafletMap | null>(null)
  const [legendOpen, setLegendOpen] = useState(() => window.innerWidth > 900)
  const wrapper = useRef<HTMLDivElement>(null)
  // Di Linimasa legenda tertutup dulu supaya tidak menutupi titik kunjungan (tetap bisa dibuka lewat tombolnya).
  const linimasa = !!props.overlays
  useEffect(() => {
    if (linimasa) setLegendOpen(false)
  }, [linimasa])

  const focusKey = focus.map((f) => f.properties.code).join()
  const fit = useCallback(() => {
    if (!map || !focus.length) return
    const bounds = L.geoJSON(focus).getBounds()
    if (!bounds.isValid()) return
    map.invalidateSize({ animate: false }) // ukuran bisa baru berubah (bottom sheet terbuka)
    // Tanpa animasi: Leaflet mengabaikan setView baru selama animasi zoom masih berjalan,
    // sehingga pilihan beruntun bisa "tersangkut" di wilayah sebelumnya.
    map.fitBounds(bounds, fitPadding(map.getSize().x > 760))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, focusKey])

  useEffect(fit, [fit])

  // Ukuran kontainer berubah (bottom sheet, rotasi layar) → Leaflet perlu diberi tahu.
  useEffect(() => {
    if (!map || !wrapper.current) return
    const observer = new ResizeObserver(() => map.invalidateSize())
    observer.observe(wrapper.current)
    return () => observer.disconnect()
  }, [map])

  const stat = popup && statsFor(popup.feature.properties.code)
  const visit = popup && props.ringkas && popup.feature.properties.level <= 4 ? sumRingkas(props.ringkas, popup.feature.properties.code) : null

  return (
    <div className="map-canvas" ref={wrapper}>
      <MapContainer
        ref={setMap}
        bounds={START_BOUNDS}
        // perkiraan lebar peta sebelum ukurannya diketahui (desktop: layar dikurangi sidebar)
        boundsOptions={fitPadding(window.innerWidth > 1100)}
        minZoom={6}
        zoomControl={false}
        className="leaflet-root"
      >
        <PetaDasar onChange={setSatelit} />
        <LayersControl position="topright">
          <LayersControl.BaseLayer checked name="Peta jalan (OpenStreetMap)">
            <TileLayer
              url="https://tile.openstreetmap.org/{z}/{x}/{y}.png"
              maxZoom={19}
              attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
            />
          </LayersControl.BaseLayer>
          <LayersControl.BaseLayer name={SATELIT}>
            <TileLayer
              url="https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}"
              maxZoom={19}
              attribution="Citra &copy; Esri, Maxar, Earthstar Geographics"
            />
          </LayersControl.BaseLayer>
          <LayersControl.Overlay checked name="Batas wilayah">
            <LayerGroup>
              <RegionBoundaryLayer
                features={props.features}
                container={props.container}
                selectedCode={props.selectedCode}
                dimmed={props.dimmed}
                satelit={satelit}
                onSelect={props.onSelect}
              />
            </LayerGroup>
          </LayersControl.Overlay>
          {props.ringkas && (
            <LayersControl.Overlay checked name="Daerah dikunjungi">
              <LayerGroup>
                <VisitedLayer features={props.features} ringkas={props.ringkas} satelit={satelit} />
              </LayerGroup>
            </LayersControl.Overlay>
          )}
        </LayersControl>
        {props.overlays}
        <ScaleControl position="bottomleft" imperial={false} />

        {popup && (
          <Popup
            key={`${popup.feature.properties.code}-${popup.at.lat}-${popup.at.lng}`}
            position={popup.at}
            // `remove` juga terpicu saat popup diganti; App hanya menutup bila masih popup yang sama.
            eventHandlers={{ remove: () => props.onClosePopup(popup) }}
          >
            <div className="region-popup">
              <strong>{popup.feature.properties.name}</strong>
              <span>
                {levelLabel(popup.feature.properties)} · {popup.feature.properties.code}
              </span>
              {stat ? (
                <p>
                  {fmt(stat.total)} relawan
                </p>
              ) : (
                <p>Belum ada data statistik</p>
              )}
              {visit && (
                <p>
                  {visit.kunjungan ? `${visit.kunjungan} kunjungan, terakhir ${visit.terakhir}` : "Belum pernah dikunjungi"}{user && ` · ${visit.penerima} penerima`}
                </p>
              )}
            </div>
          </Popup>
        )}
      </MapContainer>

      <MapControls
        map={map}
        onReset={fit}
        legendOpen={legendOpen}
        onToggleLegend={() => setLegendOpen((open) => !open)}
      />
    </div>
  )
}
