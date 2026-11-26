import { useCallback, useRef } from "react"
import { GeoJSON } from "react-leaflet"
import type { LatLng, Layer, PathOptions } from "leaflet"
import type { Feature, FeatureCollection } from "geojson"
import {
  NEUTRAL_COLOR,
  SELECTED_COLOR,
  colorFor,
  statsFor,
  type RegionFeature,
} from "../data"
import { useStore } from "../store"

const ATTRIBUTION = "Batas wilayah: BPS Wilkerstat 2025 (kecamatan, desa, SLS); provinsi dan kabupaten: BPS 2020 via HDX (CC BY-IGO)"

type Props = {
  features: RegionFeature[]
  container: RegionFeature | null // wilayah induk, digambar sebagai garis referensi
  selectedCode: string | null
  dimmed: Set<string> // kode yang tidak lolos filter
  onSelect: (feature: RegionFeature, at: LatLng) => void
}

export function RegionBoundaryLayer({ features, container, selectedCode, dimmed, onSelect }: Props) {
  const { rev } = useStore() // data suara berubah -> warna dihitung ulang
  const onSelectRef = useRef(onSelect)
  onSelectRef.current = onSelect

  // Tiga kondisi visual: terpilih, berdasarkan statistik (gradasi), netral (tanpa data).
  const style = useCallback(
    (feature?: RegionFeature): PathOptions => {
      if (!feature) return {}
      const { code } = feature.properties
      if (code === selectedCode)
        return { color: SELECTED_COLOR, weight: 4, fillColor: SELECTED_COLOR, fillOpacity: 0.45 }
      const stat = statsFor(code)
      const faded = dimmed.has(code)
      return {
        color: "#3f5a4b",
        weight: 1.5,
        opacity: faded ? 0.35 : 1,
        fillColor: stat ? colorFor(stat.percent) : NEUTRAL_COLOR,
        fillOpacity: faded ? 0.06 : stat ? 0.55 : 0.2,
      }
    },
    [selectedCode, dimmed],
  )

  const onEachFeature = useCallback((feature: RegionFeature, layer: Layer) => {
    const { name, level } = feature.properties
    // SLS: nama lengkap panjang & saling menimpa di peta; label cukup "RT 030", nama penuh ada di popup.
    layer.bindTooltip(level === 5 ? (name.match(/^(RT|RW)\s*\d+\w*/i)?.[0] ?? name) : name, {
      permanent: true,
      direction: "center",
      className: "region-label",
    })
    layer.on("click", (e) => onSelectRef.current(feature, e.latlng))
  }, [])

  // `data` pada <GeoJSON> tidak reaktif, jadi layer dibuat ulang lewat `key`.
  const key = `${rev}:${features.map((f) => f.properties.code).join()}`
  return (
    <>
      {container && (
        <GeoJSON
          key={`induk-${container.properties.code}`}
          data={container}
          interactive={false}
          style={{ fill: false, color: "#14291f", weight: 3, dashArray: "8 6" }}
        />
      )}
      {features.length > 0 && (
        <GeoJSON
          key={key}
          data={{ type: "FeatureCollection", features } as FeatureCollection}
          style={style as (f?: Feature) => PathOptions}
          onEachFeature={onEachFeature as (f: Feature, l: Layer) => void}
          attribution={ATTRIBUTION}
        />
      )}
    </>
  )
}
