import { Fragment, useEffect, useMemo, useState } from "react"
import L from "leaflet"
import { GeoJSON, Marker, Polyline, Tooltip, useMap } from "react-leaflet"
import { Icon } from "../Icon"
import { api } from "../api"
import type { Desa, RegionFeature } from "../data"
import { GARIS, fmt, pusatDesa } from "../data"
import type { Kunjungan, Ringkas } from "../../shared/kunjungan.ts"
import { shiftDay, todayLocal } from "../admin/shared"

// ---------------------------------------------------------------------------
// Data: ringkasan per desa (lapisan "daerah dikunjungi", kartu wilayah) dan kunjungan per rentang (linimasa).
// Yang sudah masuk: rincian dalam wilayahnya. Pengunjung (`publik`): hanya jumlah per tanggal per desa.
// ---------------------------------------------------------------------------
type Hari = { tanggal: string; desa: string; n: number }
const kunjunganPublik = async () => (await api<{ rows: Hari[] }>("GET", "/api/publik/kunjungan")).data

/** Satu titik di linimasa. `jumlah` hanya ada pada titik pengunjung (satu titik = satu desa pada satu tanggal). */
type Titik = Pick<Kunjungan, "id" | "tanggal" | "mulai" | "selesai" | "lat" | "lng" | "desa" | "kontak"> & { tujuan: string; jumlah?: number }
const banyak = (p: Titik) => p.jumlah ?? 1
const jumlahkan = (rows: Titik[]) => rows.reduce((n, p) => n + banyak(p), 0)

export function useRingkas(enabled: boolean, publik = false) {
  const [rows, setRows] = useState<Map<string, Ringkas> | null>(null)
  useEffect(() => {
    if (!enabled) return setRows(null)
    let live = true
    if (publik)
      kunjunganPublik().then(({ rows }) => {
        if (!live || !rows) return
        const m = new Map<string, Ringkas>()
        for (const r of rows) {
          const x = m.get(r.desa) ?? { desa: r.desa, kunjungan: 0, terakhir: "", penerima: 0, kontak: 0 }
          x.kunjungan += r.n
          if (r.tanggal > x.terakhir) x.terakhir = r.tanggal
          m.set(r.desa, x)
        }
        setRows(m)
      })
    else api<{ rows: Ringkas[] }>("GET", "/api/ringkas/desa").then(({ data }) => live && !data.error && setRows(new Map(data.rows.map((r) => [r.desa, r]))))
    return () => {
      live = false
    }
  }, [enabled, publik])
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

/** Warna titik = berapa kali desanya dikunjungi dalam rentang tanggal: merah, kuning, hijau. */
const KALI = ["1 kali", "2 kali", "3 kali atau lebih"]
const kelasKali = (n: number) => `k${Math.min(n, 3)}`

export function useTimeline(enabled: boolean, publik = false) {
  const [dari, setDari] = useState("2020-01-01") // bawaan: semua yang pernah tercatat (batas terawal di server)
  const [sampai, setSampai] = useState(todayLocal)
  const [rows, setRows] = useState<Titik[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [day, setDay] = useState("semua") // "semua" = seluruh rentang; selain itu satu tanggal
  const [total, setTotal] = useState(0)
  const [active, setActive] = useState<string | null>(null)

  useEffect(() => {
    if (!enabled) return
    let live = true
    setLoading(true)
    if (publik) {
      kunjunganPublik().then(async (data) => {
        const dalam = (data.rows ?? []).filter((r) => r.tanggal >= dari && r.tanggal <= sampai)
        const pusat = await pusatDesa(dalam.map((r) => r.desa))
        if (!live) return
        const titik = dalam.flatMap((r) => {
          const p = pusat.get(r.desa)
          return p ? [{ id: `${r.tanggal}-${r.desa}`, tanggal: r.tanggal, mulai: "", selesai: "", lat: p[0], lng: p[1], desa: r.desa, kontak: null, tujuan: "", jumlah: r.n }] : []
        })
        ;(setError(data.error ?? null), setTotal(titik.length), setRows(titik), setActive(null), setLoading(false))
      })
      return () => {
        live = false
      }
    }
    api<{ rows: Kunjungan[]; total: number }>("GET", `/api/kunjungan?dari=${dari}&sampai=${sampai}&limit=500`).then(({ data }) => {
      if (!live) return
      if (data.error) setError(data.error)
      // hari terbaru di atas; dalam satu hari urut jam, supaya nomor rutenya benar
      else (setError(null), setTotal(data.total), setRows([...data.rows].sort((a, b) => b.tanggal.localeCompare(a.tanggal) || a.mulai.localeCompare(b.mulai))), setActive(null))
      setLoading(false)
    })
    return () => {
      live = false
    }
  }, [enabled, publik, dari, sampai])

  const days = useMemo(() => {
    const m = new Map<string, number>()
    for (const r of rows) m.set(r.tanggal, (m.get(r.tanggal) ?? 0) + banyak(r))
    return [...m].map(([tanggal, n]) => ({ tanggal, n })).sort((a, b) => b.tanggal.localeCompare(a.tanggal))
  }, [rows])
  const selected = day === "semua" || days.some((d) => d.tanggal === day) ? day : "semua"
  const visible = useMemo(() => rows.filter((r) => selected === "semua" || r.tanggal === selected), [rows, selected])
  // shortcut: yang sudah masuk dihitung dari 500 kunjungan terbaru, hitung di server bila lebih
  const kali = useMemo(() => rows.reduce((m, r) => m.set(r.desa, (m.get(r.desa) ?? 0) + banyak(r)), new Map<string, number>()), [rows])
  return { publik, kali, dari, setDari, sampai, setSampai, rows, total, loading, error, days, day: selected, setDay, visible, active, setActive }
}
export type Timeline = ReturnType<typeof useTimeline>

// ---------------------------------------------------------------------------
// Lapisan peta
// ---------------------------------------------------------------------------
const pin = (kali: number, active: boolean) =>
  L.divIcon({
    className: "tl-pin-wrap",
    html: `<span class="tl-pin ${kelasKali(kali)} ${active ? "active" : ""}"><svg viewBox="0 0 32 42" aria-hidden="true"><path d="M16 1.5C8 1.5 1.5 8 1.5 16 1.5 26.5 16 40.5 16 40.5S30.5 26.5 30.5 16C30.5 8 24 1.5 16 1.5Z"/></svg><b>${kali}</b></span>`,
    iconSize: [32, 42],
    iconAnchor: [16, 41],
  })

/** Rute dan penanda lokasi (di dalam MapContainer). */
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
    const m = new Map<string, Titik[]>()
    for (const p of pts) m.set(p.tanggal, [...(m.get(p.tanggal) ?? []), p])
    return [...m.values()]
  }, [key])

  return (
    <>
      {byDay.map((day) => (
        <Fragment key={day[0].tanggal}>
          {/* garis rute satu warna netral: merah/kuning/hijau hanya berarti jumlah kunjungan */}
          {!tl.publik && day.length > 1 && <Polyline positions={day.map((p) => [p.lat, p.lng] as [number, number])} pathOptions={{ color: "#33566b", weight: 4, opacity: 0.7, dashArray: "8 8" }} />}
          {day.map((p) => {
            const k = tl.kali.get(p.desa) ?? 1
            return (
              <Marker key={p.id} position={[p.lat, p.lng]} icon={pin(k, p.id === tl.active)} eventHandlers={{ click: () => tl.setActive(p.id) }}>
                <Tooltip direction="top" offset={[0, -38]}>{tl.publik ? `Desa ini dikunjungi ${k} kali` : `${p.mulai} · ${p.tujuan} · desa dikunjungi ${k} kali`}</Tooltip>
              </Marker>
            )
          })}
        </Fragment>
      ))}
    </>
  )
}

/** Garis tebal putus-putus di batas wilayah yang pernah dikunjungi; tidak menangkap klik, jadi pemilihan wilayah tetap normal. */
export function VisitedLayer({ features, ringkas, satelit }: { features: RegionFeature[]; ringkas: Map<string, Ringkas> | null; satelit: boolean }) {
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
      key={`${satelit}:${visited.map((f) => f.properties.code).join()}`}
      data={{ type: "FeatureCollection", features: visited } as never}
      style={{ color: satelit ? GARIS.satelit.kunjungan : GARIS.jalan.kunjungan, weight: 4, fillOpacity: 0, dashArray: "2 7", lineCap: "round" }}
      interactive={false}
    />
  )
}

// ---------------------------------------------------------------------------
// Panel
// ---------------------------------------------------------------------------
const km = (a: Titik, b: Titik) => {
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

  // titik pengunjung berada di tengah desa tanpa urutan jam, jadi jarak dan rute tidak dihitung
  const totalKm = v.reduce((s, p, i) => s + (!tl.publik && i && p.tanggal === v[i - 1].tanggal ? km(v[i - 1], p) : 0), 0)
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
            <button className={tl.day === "semua" ? "on" : ""} onClick={() => tl.setDay("semua")}>Semua<small>{jumlahkan(tl.rows)}</small></button>
            {tl.days.map((d) => (
              <button key={d.tanggal} className={tl.day === d.tanggal ? "on" : ""} onClick={() => tl.setDay(d.tanggal)}>{short(d.tanggal)}<small>{d.n}</small></button>
            ))}
          </div>
        )}
        <ul className="tl-legenda" aria-label="Arti warna dan angka titik: jumlah kunjungan ke desa">
          {KALI.map((teks, i) => <li key={teks}><i className={kelasKali(i + 1)} />{teks}</li>)}
        </ul>
      </header>

      {tl.error && <p className="ad-error" role="alert">{tl.error}</p>}
      {tl.loading && <p className="tl-empty">Memuat…</p>}
      {!tl.loading && !tl.error && v.length === 0 && <p className="tl-empty">Belum ada kunjungan di rentang ini.</p>}

      {v.length > 0 && (
        <>
          <p className="tl-summary">
            {tl.publik ? `${fmt(jumlahkan(v))} kunjungan` : `${v.length} titik`} · {desaCount} desa{totalKm > 0 && ` · ${fmt(Math.round(totalKm * 10) / 10)} km`}{tl.total > tl.rows.length && ` · ${tl.rows.length} terbaru dari ${tl.total}`}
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
                  {same && !tl.publik && (
                    <div className="tl-leg">
                      {gap !== null && gap > 0 ? `perjalanan ${dur(gap)} · ` : ""}{fmt(Math.round(km(prev, p) * 10) / 10)} km
                    </div>
                  )}
                  {!same && tl.day === "semua" && <div className="tl-date">{short(p.tanggal)}</div>}
                  <button id={`tl-${p.id}`} className={`tl-stop ${p.id === tl.active ? "active" : ""}`} onClick={() => tl.setActive(p.id)}>
                    <span className={`tl-num ${kelasKali(tl.kali.get(p.desa) ?? 1)}`}>{tl.kali.get(p.desa)}</span>
                    <span className="tl-body">
                      <strong>{d?.name ?? p.desa}{d && <small>, Kec. {d.kecName}</small>}</strong>
                      <small>
                        {tl.publik ? `${banyak(p)} kunjungan hari itu` : <>{p.mulai}{p.selesai && `–${p.selesai} (${dur(minutes(p.selesai) - minutes(p.mulai))})`} · {p.tujuan}</>}
                      </small>
                      <small>
                        desa dikunjungi {tl.kali.get(p.desa)} kali
                      </small>
                      {p.kontak && <small>kontak {p.kontak.nama}</small>}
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
