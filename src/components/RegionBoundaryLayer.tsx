import { useCallback, useRef } from "react"
import { GeoJSON } from "react-leaflet"
import type { LatLng, Layer, PathOptions } from "leaflet"
import type { Feature, FeatureCollection } from "geojson"
import {
  GARIS,
  NEUTRAL_COLOR,
  colorFor,
  fmt,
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
  satelit: boolean
  onSelect: (feature: RegionFeature, at: LatLng) => void
}

export function RegionBoundaryLayer({ features, container, selectedCode, dimmed, satelit, onSelect }: Props) {
  const garis = satelit ? GARIS.satelit : GARIS.jalan
  const { rev } = useStore() // data suara berubah -> warna dihitung ulang
  const onSelectRef = useRef(onSelect)
  onSelectRef.current = onSelect

  // Tiga kondisi visual: terpilih, berdasarkan statistik (gradasi), netral (tanpa data).
  const style = useCallback(
    (feature?: RegionFeature): PathOptions => {
      if (!feature) return {}
      const { code } = feature.properties
      if (code === selectedCode)
        return { color: garis.dipilih, weight: 4, fillColor: garis.dipilih, fillOpacity: satelit ? 0.25 : 0.45 }
      const stat = statsFor(code)
      const faded = dimmed.has(code)
      return {
        color: garis.batas,
        weight: 2,
        opacity: faded ? 0.35 : 1,
        fillColor: stat ? colorFor(stat.percent) : NEUTRAL_COLOR,
        fillOpacity: faded ? 0.04 : stat ? (satelit ? 0.3 : 0.5) : satelit ? 0.05 : 0.15,
      }
    },
    [selectedCode, dimmed, satelit],
  )

  const onEachFeature = useCallback((feature: RegionFeature, layer: Layer) => {
    const { code, name, level } = feature.properties
    const stat = statsFor(code)
    const pendek = level === 5 ? (name.match(/^(RT|RW)\s*\d+\w*/i)?.[0] ?? name) : name
    // SLS: nama lengkap panjang & saling menimpa di peta; label cukup "RT 030", nama penuh ada di popup.
    layer.bindTooltip(stat ? `${pendek}<br><b>${fmt(stat.total)}</b>` : pendek, {
      permanent: true,
      direction: "center",
      className: "region-label",
    })
    layer.on("click", (e) => onSelectRef.current(feature, e.latlng))
  }, [])

  // `data` pada <GeoJSON> tidak reaktif, jadi layer dibuat ulang lewat `key`.
  // `satelit` ikut di key: lapisan dipasang ulang berurutan sehingga tepi gelap tetap berada di bawah garisnya.
  const key = `${satelit}:${rev}:${features.map((f) => f.properties.code).join()}`
  return (
    <>
      {satelit && features.length > 0 && (
        <GeoJSON key={`tepi-${key}`} data={{ type: "FeatureCollection", features } as FeatureCollection} interactive={false} style={{ fill: false, color: "#111", weight: 4.5, opacity: 0.7 }} />
      )}
      {container && (
        <GeoJSON
          key={`induk-${satelit}-${container.properties.code}`}
          data={container}
          interactive={false}
          style={{ fill: false, color: garis.induk, weight: 3.5, dashArray: "8 6" }}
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
