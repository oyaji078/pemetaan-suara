// Peta wilayah akun di beranda koordinator: desa sendiri berwarna dan bernama, desa lain sekecamatan samar sebagai patokan.
import { useEffect, useMemo, useState } from "react"
import L from "leaflet"
import { GeoJSON, LayersControl, MapContainer, TileLayer, useMapEvents } from "react-leaflet"
import "leaflet/dist/leaflet.css"
import { GARIS, loadChildren, type Desa, type RegionFeature } from "../data"

const SATELIT = "Citra satelit (Esri)"
const anak = (code: string, level: 3 | 4) => loadChildren({ properties: { code, level } } as unknown as RegionFeature).then((f) => f ?? [])
// Isi tooltip/popup dibuat sebagai simpul teks, tidak pernah ditafsirkan sebagai HTML.
const teks = (...baris: string[]) => {
  const el = document.createElement("div")
  el.append(...baris.map((b, i) => Object.assign(document.createElement(i ? "div" : "strong"), { textContent: b })))
  return el
}

function PetaDasar({ onChange }: { onChange: (satelit: boolean) => void }) {
  useMapEvents({ baselayerchange: (e) => onChange(e.name === SATELIT) })
  return null
}

type Props = {
  desa: Desa[] // wilayah akun
  warna: (code: string) => string
  /** Baris tambahan saat desa diketuk. */
  info: (code: string) => string[]
  /** Tampilkan batas dusun/RT di dalam desa sendiri. */
  sls?: boolean
}

export default function PetaWilayah({ desa, warna, info, sls }: Props) {
  const [geo, setGeo] = useState<{ semua: RegionFeature[]; rt: RegionFeature[] } | null>(null)
  const [satelit, setSatelit] = useState(false)
  const kunci = desa.map((d) => d.code).join()
  const milik = useMemo(() => new Set(desa.map((d) => d.code)), [kunci])

  useEffect(() => {
    let batal = false
    Promise.all([
      Promise.all([...new Set(desa.map((d) => d.kec))].map((k) => anak(k, 3))),
      sls ? Promise.all(desa.map((d) => anak(d.code, 4))) : [],
    ]).then(([semua, rt]) => !batal && setGeo({ semua: semua.flat(), rt: rt.flat() }))
    return () => void (batal = true)
  }, [kunci, sls])

  if (!geo) return <p className="ad-muted">Memuat peta…</p>
  const punya = geo.semua.filter((f) => milik.has(f.properties.code))
  if (!punya.length) return <p className="ad-muted">Batas wilayah Anda belum tersedia.</p>
  const garis = GARIS[satelit ? "satelit" : "jalan"]
  const koleksi = (features: RegionFeature[]) => ({ type: "FeatureCollection" as const, features })

  return (
    <>
      <MapContainer className="pw" bounds={L.geoJSON(punya).getBounds()} boundsOptions={{ padding: [12, 12] }} zoomSnap={0.25} scrollWheelZoom={false}>
        <PetaDasar onChange={setSatelit} />
        <LayersControl position="topright">
          <LayersControl.BaseLayer checked name="Peta jalan (OpenStreetMap)">
            <TileLayer url="https://tile.openstreetmap.org/{z}/{x}/{y}.png" maxZoom={19} attribution="&copy; OpenStreetMap" />
          </LayersControl.BaseLayer>
          <LayersControl.BaseLayer name={SATELIT}>
            <TileLayer url="https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}" maxZoom={19} attribution="Citra &copy; Esri, Maxar, Earthstar Geographics" />
          </LayersControl.BaseLayer>
        </LayersControl>
        <GeoJSON
          key={`lain-${satelit}-${kunci}`}
          data={koleksi(geo.semua.filter((f) => !milik.has(f.properties.code)))}
          style={{ color: garis.batas, weight: 1, opacity: 0.5, dashArray: "4 5", fill: false }}
          interactive={false}
        />
        {/* key memuat warna dan info: lapisan GeoJSON tidak memperbarui popup sendiri. */}
        <GeoJSON
          key={`milik-${satelit}-${punya.map((f) => warna(f.properties.code) + info(f.properties.code).join()).join()}`}
          data={koleksi(punya)}
          style={(f) => ({ color: garis.batas, weight: 2.5, fillColor: warna(f!.properties.code), fillOpacity: satelit ? 0.25 : 0.4 })}
          onEachFeature={(f, layer) => {
            layer.bindTooltip(teks(f.properties.name), { permanent: true, direction: "center", className: "pw-nama" })
            if (!sls) layer.bindPopup(teks(f.properties.name, ...info(f.properties.code)))
          }}
        />
        {geo.rt.length > 0 && (
          <GeoJSON
            key={`rt-${satelit}-${kunci}`}
            data={koleksi(geo.rt)}
            style={{ color: garis.induk, weight: 1, fillOpacity: 0 }}
            onEachFeature={(f, layer) => layer.bindPopup(teks(f.properties.name))}
          />
        )}
      </MapContainer>
      {geo.rt.length > 0 && (
        <details className="pw-daftar">
          <summary>{geo.rt.length} dusun/RT di wilayah Anda (ketuk peta untuk melihat letaknya)</summary>
          <ul>{geo.rt.map((f) => <li key={f.properties.code}>{f.properties.name}</li>).sort((a, b) => String(a.props.children).localeCompare(String(b.props.children), "id", { numeric: true }))}</ul>
        </details>
      )}
    </>
  )
}
