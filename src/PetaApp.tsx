import { useCallback, useEffect, useMemo, useState } from "react"
import type { LatLng } from "leaflet"
import { Icon } from "./Icon"
import BilahUtama from "./components/BilahUtama"
import HubungiAdmin from "./components/HubungiAdmin"
import {
  LEVEL_NAMES,
  STATUS_LABEL, 
  fmt,
  levelLabel,
  resolvePath,
  statsFor,
  statusOf,
  useChildren,
  useDesaIndex,
  type RegionFeature,
  type Status,
} from "./data"
import { InteractiveMap, type MapPopup } from "./components/InteractiveMap"
import { Breadcrumb, RegionSelector } from "./components/RegionSelector"
import { TimelinePanel, VisitLayer, useRingkas, useTimeline } from "./components/Linimasa"
import { RegionDetail } from "./components/RegionDetail"
import { Statistics } from "./components/Statistics"
import { bolehLinimasa, currentUser, useStore } from "./store"

// Wilayah yang dibuka saat aplikasi dimuat (kode BPS: provinsi → kab → kecamatan).
const START_PATH = ["ID52", "ID5203", "ID5203070"] // NTB → Lombok Timur → Selong

type Category = "semua" | Status
const CATEGORIES: Category[] = ["semua", "prioritas", "potensial", "kuat"]
const NO_REGIONS: RegionFeature[] = []

type Tampilan = "Peta" | "Daftar" | "Linimasa"

/** `dalamPanel`: dipasang di menu Peta pada panel, tanpa bilah atas dan tanpa mengubah alamat. */
export default function PetaApp({ dalamPanel = false }: { dalamPanel?: boolean }) {
  const store = useStore()
  const user = currentUser(store)
  const rev = store.rev // berubah setiap hitungan dari server berubah → statistik dihitung ulang
  const [path, setPathState] = useState<RegionFeature[]>([])
  const [popup, setPopup] = useState<MapPopup | null>(null)
  const [category, setCategory] = useState<Category>("semua")
  const [query, setQuery] = useState("")
  const [panelOpen, setPanelOpen] = useState(false)
  const [mapFull, setMapFull] = useState(false)
  // #/linimasa membuka tab Linimasa; menu di bilah atas dan tab di peta saling mengikuti.
  const [view, setView] = useState<Tampilan>(() => (location.hash === "#/linimasa" ? "Linimasa" : "Peta"))
  const adaLinimasa = bolehLinimasa(store)
  const publik = adaLinimasa && !user // pengunjung: hanya jumlah
  const pilihTampilan = (v: Tampilan) => {
    setView(v)
    if (!dalamPanel) history.replaceState(null, "", v === "Linimasa" ? "#/linimasa" : "#/")
  }
  useEffect(() => {
    if (dalamPanel) return
    const ikut = () => setView((v) => (location.hash === "#/linimasa" ? "Linimasa" : v === "Linimasa" ? "Peta" : v))
    addEventListener("hashchange", ikut)
    return () => removeEventListener("hashchange", ikut)
  }, [dalamPanel])
  const ringkas = useRingkas(adaLinimasa, publik)
  const timeline = useTimeline(adaLinimasa && view === "Linimasa", publik)
  const desaIndex = useDesaIndex()
  const places = useMemo(() => new Map((desaIndex ?? []).map((d) => [d.code, d])), [desaIndex])
  useEffect(() => {
    if (view === "Linimasa" && store.ready && !adaLinimasa) setView("Peta")
  }, [view, store.ready, adaLinimasa])
  const [sortDesc, setSortDesc] = useState(true)
  const [ready, setReady] = useState(false) // wilayah awal sudah dimuat

  useEffect(() => {
    resolvePath(START_PATH).then((start) => {
      setPathState(start)
      setReady(true)
    })
  }, [])

  const setPath = useCallback((next: RegionFeature[]) => {
    setPathState(next)
    setPopup(null)
  }, [])

  // Memilih wilayah = menjadikannya ujung rantai; leluhurnya dipertahankan.
  const select = useCallback((feature: RegionFeature, at?: LatLng) => {
    setPathState((p) => [...p.filter((r) => r.properties.level < feature.properties.level), feature])
    setPopup(at ? { feature, at } : null)
  }, [])

  const current = path.at(-1) ?? null
  const kids = useChildren(current)
  const siblings = useChildren(path.length ? (path.at(-2) ?? null) : undefined)
  // Desa/kelurahan tidak punya anak: tetap tampil di antara saudaranya.
  const shown = kids ?? siblings ?? NO_REGIONS
  const container = kids ? current : (path.at(-2) ?? null)

  const q = query.trim().toLowerCase()
  const rows = useMemo(
    () => shown.map((feature) => ({ feature, stat: statsFor(feature.properties.code) })),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [shown, rev],
  )
  const visible = useMemo(
    () =>
      rows.filter(
        (r) =>
          (category === "semua" || (r.stat && statusOf(r.stat.percent) === category)) &&
          r.feature.properties.name.toLowerCase().includes(q),
      ),
    [rows, category, q],
  )
  const dimmed = useMemo(() => {
    const keep = new Set(visible.map((r) => r.feature.properties.code))
    return new Set(shown.map((f) => f.properties.code).filter((code) => !keep.has(code)))
  }, [shown, visible])
  const listed = useMemo(
    () =>
      [...visible].sort((a, b) => {
        if (!a.stat || !b.stat) return a.stat ? -1 : b.stat ? 1 : 0 // tanpa data selalu di bawah
        return sortDesc ? b.stat.percent - a.stat.percent : a.stat.percent - b.stat.percent
      }),
    [visible, sortDesc],
  )

  const countOf = (c: Category) =>
    c === "semua" ? rows.length : rows.filter((r) => r.stat && statusOf(r.stat.percent) === c).length
  const attention = rows.filter((r) => r.stat && r.stat.percent < 35)
  const activeFilters = (category === "semua" ? 0 : 1) + (q ? 1 : 0)
  const shownLevel = shown[0] ? LEVEL_NAMES[shown[0].properties.level].toLowerCase() : "wilayah"

  return (
    <div className={`app-shell ${dalamPanel ? "dalam-panel" : ""}`}>
      <div className="ambient ambient-one" />
      <div className="ambient ambient-two" />

      {!dalamPanel && <BilahUtama
        aktif={view === "Linimasa" ? "linimasa" : "peta"}
        awal={
          <button className="mobile-menu" onClick={() => setPanelOpen(true)} aria-label="Buka panel wilayah">
            <Icon name="menu" />
          </button>
        }
        tengah={
          <div className="topbar-location">
            <Icon name="pin" size={17} />
            <div>
              <span>Wilayah aktif</span>
              <strong>{path.length ? path.map((r) => r.properties.name).slice(-2).join(", ") : "Semua provinsi"}</strong>
            </div>
          </div>
        }
      />}

      <main>
        <section className="intro">
          <Statistics region={current} />
        </section>

        <section className="workspace">
          <aside className={`sidebar glass ${panelOpen ? "open" : ""}`}>
            <div className="sidebar-head">
              <div>
                <span className="section-kicker">JELAJAHI PETA</span>
                <h2>Peta relawan</h2>
              </div>
              <button className="close-mobile" onClick={() => setPanelOpen(false)} aria-label="Tutup panel">
                <Icon name="x" />
              </button>
            </div>

            <label className="search-box">
              <Icon name="search" size={19} />
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={`Cari ${shownLevel}…`}
              />
              {query && (
                <button onClick={() => setQuery("")} aria-label="Hapus pencarian">
                  <Icon name="x" size={15} />
                </button>
              )}
            </label>
            {q && (
              <div className="search-results">
                {visible.slice(0, 8).map(({ feature }) => (
                  <button
                    key={feature.properties.code}
                    onClick={() => {
                      select(feature)
                      setPanelOpen(false)
                    }}
                  >
                    <Icon name="pin" size={14} /> {feature.properties.name}
                  </button>
                ))}
                {!visible.length && <p>Tidak ada {shownLevel} yang cocok.</p>}
              </div>
            )}

            <RegionSelector path={path} onChange={setPath} />

            <div className="filter-title">
              <span>Sebaran dibanding wilayah terbanyak</span>
              <button onClick={() => setCategory("semua")}>Atur ulang</button>
            </div>
            <div className="category-list">
              {CATEGORIES.map((item, index) => (
                <button
                  key={item}
                  onClick={() => setCategory(item)}
                  className={category === item ? "selected" : ""}
                >
                  <span className={`category-icon cat-${index}`}>
                    <Icon name={index === 0 ? "map" : index === 1 ? "activity" : "layers"} size={17} />
                  </span>
                  <span>
                    {item === "semua" ? "Semua wilayah" : STATUS_LABEL[item]}
                    <small>
                      {countOf(item)} {shownLevel}
                    </small>
                  </span>
                  <i />
                </button>
              ))}
            </div>

            {attention.length > 0 && (
              <div className="insight-card">
                <span className="insight-icon">
                  <Icon name="sparkles" size={18} />
                </span>
                <div>
                  <strong>{attention.length} wilayah masih sedikit</strong>
                  <p>{attention.map((r) => r.feature.properties.name).join(", ")} jumlahnya di bawah 35% dari wilayah terbanyak.</p>
                  <button onClick={() => setCategory("prioritas")}>
                    Tampilkan saja yang prioritas <Icon name="chevron" size={13} />
                  </button>
                </div>
              </div>
            )}
          </aside>

          <div className={`map-panel ${view === "Linimasa" ? "is-timeline" : ""} ${mapFull ? "map-fullscreen" : ""}`}>
            <div className="map-toolbar">
              <div className="view-switch glass">
                <button className={view === "Peta" ? "active" : ""} onClick={() => pilihTampilan("Peta")}>
                  <Icon name="map" size={17} /> Sebaran
                </button>
                <button className={view === "Daftar" ? "active" : ""} onClick={() => pilihTampilan("Daftar")}>
                  <Icon name="menu" size={17} /> Daftar
                </button>
                {adaLinimasa && (
                  <button className={view === "Linimasa" ? "active" : ""} onClick={() => pilihTampilan("Linimasa")}>
                    <Icon name="route" size={17} /> Linimasa
                  </button>
                )}
              </div>
              <button className="filter-button glass" onClick={() => setPanelOpen(true)}>
                <Icon name="filter" size={17} /> Wilayah & filter
                {activeFilters > 0 && <span>{activeFilters}</span>}
              </button>
              <button className="map-expand glass" onClick={() => setMapFull((v) => !v)} aria-pressed={mapFull} aria-label={mapFull ? "Keluar dari layar penuh" : "Buka peta layar penuh"}>
                <Icon name={mapFull ? "x" : "expand"} size={17} /> {mapFull ? "Tutup" : "Layar penuh"}
              </button>
              <Breadcrumb path={path} onChange={setPath} />
            </div>

            {view !== "Daftar" ? (
              <InteractiveMap
                features={shown}
                container={container}
                focus={!ready ? NO_REGIONS : current ? [current] : shown}
                selectedCode={current?.properties.code ?? null}
                dimmed={dimmed}
                popup={popup}
                onClosePopup={(closed) => setPopup((p) => (p === closed ? null : p))}
                onSelect={select}
                ringkas={ringkas}
                overlays={view === "Linimasa" ? <VisitLayer tl={timeline} /> : null}
              />
            ) : (
              <div className="list-view">
                <div className="list-heading">
                  <div>
                    <span>SEBARAN RELAWAN</span>
                    <h2>
                      {listed.length} {shownLevel} ditemukan
                    </h2>
                  </div>
                  <button onClick={() => setSortDesc((v) => !v)}>
                    <Icon name="filter" size={16} /> {sortDesc ? "Terbanyak" : "Tersedikit"} dulu
                  </button>
                </div>
                {listed.map(({ feature, stat }) => (
                  <button
                    className="location-row"
                    key={feature.properties.code}
                    onClick={() => {
                      select(feature)
                      pilihTampilan("Peta")
                    }}
                  >
                    <span className={`row-level ${stat ? statusOf(stat.percent) : "kosong"}`}>
                      <Icon name="map" />
                    </span>
                    <span className="row-copy">
                      <strong>{feature.properties.name}</strong>
                      <small>
                        {levelLabel(feature.properties)} ·{" "}
                        {stat ? `${fmt(stat.total)} relawan` : user || publik ? "Belum ada data" : "Masuk untuk melihat sebaran"}
                      </small>
                    </span>
                    {stat && (
                      <span className="row-db">
                        <strong>{fmt(stat.total)}</strong>
                        <small>relawan</small>
                      </span>
                    )}
                    <Icon name="chevron" size={17} />
                  </button>
                ))}
              </div>
            )}

            {!dalamPanel && <HubungiAdmin diPeta />}
            {view === "Linimasa" && <TimelinePanel tl={timeline} places={places} />}
            <RegionDetail path={path} loading={!ready} ringkas={ringkas} onBack={() => setPath(path.slice(0, -1))} />
          </div>
        </section>
      </main>

      {panelOpen && <button className="backdrop" onClick={() => setPanelOpen(false)} aria-label="Tutup panel" />}
    </div>
  )
}
