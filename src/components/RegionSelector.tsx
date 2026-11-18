import { useEffect, useRef } from "react"
import { Icon } from "../Icon"
import { LEVEL_NAMES, useChildren, type Level, type RegionFeature } from "../data"

type Props = {
  path: RegionFeature[]
  onChange: (path: RegionFeature[]) => void
}

const LEVELS: Level[] = [1, 2, 3, 4, 5]

function LevelSelect({ level, path, onChange }: Props & { level: Level }) {
  const index = level - 1
  // Pilihan selalu disaring oleh wilayah induknya (relasi parent → child).
  const parent = index === 0 ? null : path[index - 1]
  const options = useChildren(parent)
  const value = path[index]?.properties.code ?? ""
  const placeholder =
    parent === undefined
      ? "Pilih tingkat di atasnya dulu"
      : options === undefined
        ? "Memuat…"
        : options === null
          ? "Data batas belum tersedia"
          : `Pilih ${LEVEL_NAMES[level].toLowerCase()}`

  return (
    <label className="level-select">
      <span>{LEVEL_NAMES[level]}</span>
      <select
        value={value}
        disabled={!options}
        onChange={(e) => {
          const hit = options?.find((f) => f.properties.code === e.target.value)
          onChange(hit ? [...path.slice(0, index), hit] : path.slice(0, index))
        }}
      >
        <option value="">{placeholder}</option>
        {options
          ?.slice()
          .sort((a, b) => a.properties.name.localeCompare(b.properties.name))
          .map((f) => (
            <option key={f.properties.code} value={f.properties.code}>
              {f.properties.name}
            </option>
          ))}
      </select>
    </label>
  )
}

export function RegionSelector(props: Props) {
  return (
    <div className="region-filter">
      <div className="filter-title">
        <span>Tingkat wilayah</span>
        <small>Administratif</small>
      </div>
      {LEVELS.map((level) => (
        <LevelSelect key={level} level={level} {...props} />
      ))}
    </div>
  )
}

export function Breadcrumb({ path, onChange }: Props) {
  // Di layar sempit jalur bisa lebih panjang dari tempatnya: selalu tampilkan ujungnya.
  const trail = useRef<HTMLElement>(null)
  useEffect(() => {
    if (trail.current) trail.current.scrollLeft = trail.current.scrollWidth
  }, [path])

  return (
    <div className="map-breadcrumb glass">
      <button
        className="crumb-back"
        disabled={!path.length}
        onClick={() => onChange(path.slice(0, -1))}
        aria-label="Kembali ke tingkat sebelumnya"
      >
        <Icon name="chevron" size={16} /> Kembali
      </button>
      <nav aria-label="Jalur wilayah" ref={trail}>
        <button onClick={() => onChange([])}>Semua provinsi</button>
        {path.map((region, i) => (
          <span key={region.properties.code}>
            /
            {i === path.length - 1 ? (
              <strong>{region.properties.name}</strong>
            ) : (
              <button onClick={() => onChange(path.slice(0, i + 1))}>{region.properties.name}</button>
            )}
          </span>
        ))}
      </nav>
    </div>
  )
}
