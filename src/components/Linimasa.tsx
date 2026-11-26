import { Fragment, useEffect, useMemo, useState } from "react"
import L from "leaflet"
import { GeoJSON, Marker, Polyline, Tooltip, useMap } from "react-leaflet"
import { Icon } from "../Icon"
import { api } from "../api"
import type { Desa, RegionFeature } from "../data"
import { fmt } from "../data"
import type { Kunjungan, Ringkas } from "../../shared/kunjungan.ts"
import { shiftDay, todayLocal } from "../admin/shared"

// ---------------------------------------------------------------------------
// Data: ringkasan per desa (lapisan "daerah dikunjungi", kartu wilayah) dan kunjungan per rentang (linimasa).
// Hanya untuk yang sudah masuk; server membatasi sesuai wilayah pengguna.
// ---------------------------------------------------------------------------
export function useRingkas(enabled: boolean) {
  const [rows, setRows] = useState<Map<string, Ringkas> | null>(null)
  useEffect(() => {
    if (!enabled) return setRows(null)
    let live = true
    api<{ rows: Ringkas[] }>("GET", "/api/ringkas/desa").then(({ data }) => live && !data.error && setRows(new Map(data.rows.map((r) => [r.desa, r]))))
    return () => {
      live = false
    }
  }, [enabled])
  return rows
}

/** Jumlahkan semua desa di bawah `code` (kabupaten/kecamatan/desa). */
export function sumRingkas(m: Map<string, Ringkas>, code: string) {
  const t = { kunjungan: 0, terakhir: "", penerima: 0, kontak: 0 }
  for (const [desa, r] of m)
    if (desa.startsWith(code)) {
      t.kunjungan += r.kunjungan
      t.penerima += r.penerima
      t.kontak += r.kontak
      if (r.terakhir > t.terakhir) t.terakhir = r.terakhir
    }
  return t
}

export function useTimeline(enabled: boolean) {
  const [dari, setDari] = useState(() => shiftDay(todayLocal(), -29))
  const [sampai, setSampai] = useState(todayLocal)
  const [rows, setRows] = useState<Kunjungan[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [day, setDay] = useState("") // "" = hari terbaru yang ada kunjungannya; "semua" = seluruh rentang
  const [active, setActive] = useState<string | null>(null)

  useEffect(() => {
    if (!enabled) return
    let live = true
    setLoading(true)
    api<{ rows: Kunjungan[] }>("GET", `/api/kunjungan?dari=${dari}&sampai=${sampai}&limit=500`).then(({ data }) => {
      if (!live) return
      if (data.error) setError(data.error)
      else (setError(null), setRows([...data.rows].sort((a, b) => (a.tanggal + a.mulai).localeCompare(b.tanggal + b.mulai))), setActive(null))
      setLoading(false)
    })
    return () => {
      live = false
    }
  }, [enabled, dari, sampai])

  const days = useMemo(() => {
    const m = new Map<string, number>()
    for (const r of rows) m.set(r.tanggal, (m.get(r.tanggal) ?? 0) + 1)
    return [...m].map(([tanggal, n]) => ({ tanggal, n })).sort((a, b) => b.tanggal.localeCompare(a.tanggal))
  }, [rows])
  const selected = day || days[0]?.tanggal || ""
  const visible = useMemo(() => rows.filter((r) => selected === "semua" || r.tanggal === selected), [rows, selected])
  return { dari, setDari, sampai, setSampai, rows, loading, error, days, day: selected, setDay, visible, active, setActive }
}
export type Timeline = ReturnType<typeof useTimeline>

// ---------------------------------------------------------------------------
// Lapisan peta
// ---------------------------------------------------------------------------
const COLORS = ["#0b7285", "#c2410c", "#6d28d9", "#15803d", "#be185d", "#a16207"]
const pin = (n: number, active: boolean, color: string) =>
  L.divIcon({ className: "tl-pin-wrap", html: `<span class="tl-pin ${active ? "active" : ""}" style="--c:${color}">${n}</span>`, iconSize: [30, 30], iconAnchor: [15, 15] })

/** Rute dan penanda bernomor (di dalam MapContainer). */
export function VisitLayer({ tl }: { tl: Timeline }) {
  const map = useMap()
  const pts = tl.visible
  const key = pts.map((p) => p.id).join()

  useEffect(() => {
    if (!pts.length) return
    const wide = map.getSize().x > 760
    map.fitBounds(L.latLngBounds(pts.map((p) => [p.lat, p.lng] as [number, number])), {
      paddingTopLeft: [wide ? 360 : 40, 100],
      paddingBottomRight: [wide ? 340 : 40, wide ? 40 : 40], // kartu wilayah menutupi kanan bawah di layar lebar
      maxZoom: 15,
    })
  }, [key, map])

  useEffect(() => {
    const a = pts.find((p) => p.id === tl.active)
    if (a) map.flyTo([a.lat, a.lng], Math.max(map.getZoom(), 14), { duration: 0.8 })
  }, [tl.active, map])

  const byDay = useMemo(() => {
    const m = new Map<string, Kunjungan[]>()
    for (const p of pts) m.set(p.tanggal, [...(m.get(p.tanggal) ?? []), p])
    return [...m.values()]
  }, [key])

  return (
    <>
      {byDay.map((day, d) => {
        const color = COLORS[d % COLORS.length]
        return (
          <Fragment key={day[0].tanggal}>
            {day.length > 1 && <Polyline positions={day.map((p) => [p.lat, p.lng] as [number, number])} pathOptions={{ color, weight: 4, opacity: 0.75, dashArray: "8 8" }} />}
            {day.map((p, i) => (
              <Marker key={p.id} position={[p.lat, p.lng]} icon={pin(i + 1, p.id === tl.active, color)} eventHandlers={{ click: () => tl.setActive(p.id) }}>
                <Tooltip direction="top" offset={[0, -14]}>{p.mulai} · {p.tujuan}</Tooltip>
              </Marker>
            ))}
          </Fragment>
        )
      })}
    </>
  )
}

/** Garis tebal putus-putus di batas wilayah yang pernah dikunjungi; tidak menangkap klik, jadi pemilihan wilayah tetap normal. */
export function VisitedLayer({ features, ringkas }: { features: RegionFeature[]; ringkas: Map<string, Ringkas> | null }) {
  const visited = useMemo(
    () =>
      !ringkas
        ? []
        : features.filter((f) => {
            const c = f.properties.code
            for (const [d, r] of ringkas) if (r.kunjungan > 0 && (d.startsWith(c) || c.startsWith(d))) return true
            return false
          }),
    [features, ringkas],
  )
  if (!visited.length) return null
  return (
    <GeoJSON
      key={visited.map((f) => f.properties.code).join()}
      data={{ type: "FeatureCollection", features: visited } as never}
      style={{ color: "#0b7285", weight: 4, fillOpacity: 0, dashArray: "2 7", lineCap: "round" }}
      interactive={false}
    />
  )
}

// ---------------------------------------------------------------------------
// Panel
// ---------------------------------------------------------------------------
const km = (a: Kunjungan, b: Kunjungan) => {
  const r = Math.PI / 180
  const h = Math.sin(((b.lat - a.lat) * r) / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(((b.lng - a.lng) * r) / 2) ** 2
  return 12742 * Math.asin(Math.sqrt(h))
}
const minutes = (hm: string) => +hm.slice(0, 2) * 60 + +hm.slice(3, 5)
const dur = (m: number) => (m >= 60 ? `${Math.floor(m / 60)} j${m % 60 ? ` ${m % 60} m` : ""}` : `${m} m`)
const short = (iso: string) => new Date(iso + "T00:00:00").toLocaleDateString("id-ID", { weekday: "short", day: "numeric", month: "short" })

export function TimelinePanel({ tl, places }: { tl: Timeline; places: Map<string, Desa> }) {
  const { visible: v } = tl
  const [playing, setPlaying] = useState(false)

  useEffect(() => setPlaying(false), [tl.day])
  useEffect(() => {
    if (!playing) return
    const t = setInterval(() => {
      const i = v.findIndex((x) => x.id === tl.active)
      const next = v[i + 1]
      next ? tl.setActive(next.id) : setPlaying(false)
    }, 1800)
    return () => clearInterval(t)
  }, [playing, v, tl.active])
  useEffect(() => {
    if (tl.active) document.getElementById(`tl-${tl.active}`)?.scrollIntoView({ block: "nearest", behavior: "smooth" })
  }, [tl.active])

  const totalKm = v.reduce((s, p, i) => s + (i && p.tanggal === v[i - 1].tanggal ? km(v[i - 1], p) : 0), 0)
  const people = new Set(v.flatMap((p) => p.penerima.map((x) => x.id))).size
  const desaCount = new Set(v.map((p) => p.desa)).size

  return (
    <aside className="timeline-panel glass" aria-label="Linimasa kunjungan">
      <header>
        <strong><Icon name="route" size={18} /> Linimasa</strong>
        <div className="tl-range">
          <input type="date" value={tl.dari} max={tl.sampai} onChange={(e) => e.target.value && tl.setDari(e.target.value)} aria-label="Dari tanggal" />
          <span>–</span>
          <input type="date" value={tl.sampai} min={tl.dari} max={shiftDay(todayLocal(), 1)} onChange={(e) => e.target.value && tl.setSampai(e.target.value)} aria-label="Sampai tanggal" />
        </div>
        {tl.days.length > 0 && (
          <div className="tl-days" role="group" aria-label="Pilih hari">
            <button className={tl.day === "semua" ? "on" : ""} onClick={() => tl.setDay("semua")}>Semua<small>{tl.rows.length}</small></button>
            {tl.days.map((d) => (
              <button key={d.tanggal} className={tl.day === d.tanggal ? "on" : ""} onClick={() => tl.setDay(d.tanggal)}>{short(d.tanggal)}<small>{d.n}</small></button>
            ))}
          </div>
        )}
      </header>

      {tl.error && <p className="ad-error" role="alert">{tl.error}</p>}
      {tl.loading && <p className="tl-empty">Memuat…</p>}
      {!tl.loading && !tl.error && v.length === 0 && <p className="tl-empty">Belum ada kunjungan di rentang ini.</p>}

      {v.length > 0 && (
        <>
          <p className="tl-summary">
            {v.length} titik · {desaCount} desa · {people} orang ditemui{totalKm > 0 && ` · ${fmt(Math.round(totalKm * 10) / 10)} km`}
            <button className="tl-play" onClick={() => (!playing && !tl.active && tl.setActive(v[0].id), setPlaying(!playing))} aria-pressed={playing}>
              {playing ? "■ Berhenti" : "▶ Putar"}
            </button>
          </p>
          <ol className="tl-list">
            {v.map((p, i) => {
              const prev = v[i - 1]
              const same = prev && prev.tanggal === p.tanggal
              const d = places.get(p.desa)
              const gap = same && prev.selesai ? minutes(p.mulai) - minutes(prev.selesai) : null
              return (
                <li key={p.id}>
                  {same && (
                    <div className="tl-leg">
                      {gap !== null && gap > 0 ? `perjalanan ${dur(gap)} · ` : ""}{fmt(Math.round(km(prev, p) * 10) / 10)} km
                    </div>
                  )}
                  {!same && tl.day === "semua" && <div className="tl-date">{short(p.tanggal)}</div>}
                  <button id={`tl-${p.id}`} className={`tl-stop ${p.id === tl.active ? "active" : ""}`} onClick={() => tl.setActive(p.id)}>
                    <span className="tl-num">{same ? v.slice(0, i + 1).filter((x) => x.tanggal === p.tanggal).length : 1}</span>
                    <span className="tl-body">
                      <strong>{d?.name ?? p.desa}{d && <small>, Kec. {d.kecName}</small>}</strong>
                      <small>
                        {p.mulai}{p.selesai && `–${p.selesai} (${dur(minutes(p.selesai) - minutes(p.mulai))})`} · {p.tujuan}
                      </small>
                      {(p.penerima.length > 0 || p.kontak) && (
                        <small>
                          {p.penerima.length > 0 && `${p.penerima.length} orang: ${p.penerima.slice(0, 2).map((x) => x.nama).join(", ")}${p.penerima.length > 2 ? ", …" : ""}`}
                          {p.penerima.length > 0 && p.kontak && " · "}
                          {p.kontak && `kontak ${p.kontak.nama}`}
                        </small>
                      )}
                    </span>
                  </button>
                </li>
              )
            })}
          </ol>
        </>
      )}
    </aside>
  )
}
