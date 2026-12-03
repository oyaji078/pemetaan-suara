import { useEffect, useRef, useState, type ReactNode } from "react"

// Grafik ringan berbasis SVG/HTML tanpa pustaka. Satu seri = satu warna; label hanya yang perlu; grid dibuat redup;
// setiap grafik punya tampilan tabel sebagai alternatif bagi pembaca layar dan agar angka persisnya terlihat.
const GREEN = "#1d6947"
const BLUE = "#1b5b94"
const nf = (n: number) => n.toLocaleString("id-ID")

function Alt({ head, rows }: { head: [string, string]; rows: [string, number][] }) {
  return (
    <details className="ad-chart-alt">
      <summary>Lihat sebagai tabel</summary>
      <table className="ad-dt">
        <thead><tr><th scope="col">{head[0]}</th><th scope="col" className="num">{head[1]}</th></tr></thead>
        <tbody>{rows.map(([a, b]) => <tr key={a}><td>{a}</td><td className="num">{nf(b)}</td></tr>)}</tbody>
      </table>
    </details>
  )
}

export function ChartCard({ title, sub, children, actions }: { title: string; sub?: string; children: ReactNode; actions?: ReactNode }) {
  return (
    <section className="ad-card ad-chartcard">
      <header>
        <div>
          <h2>{title}</h2>
          {sub && <p className="ad-muted">{sub}</p>}
        </div>
        {actions}
      </header>
      {children}
    </section>
  )
}

/** Batang horizontal: nama wilayah/kategori di kiri, nilai di ujung batang. */
export function HBarChart({ rows, unit = "", max: maxRows = 10 }: { rows: { label: string; value: number }[]; unit?: string; max?: number }) {
  const shown = rows.slice(0, maxRows)
  const top = Math.max(1, ...shown.map((r) => r.value))
  if (!shown.length) return <p className="ad-empty">Belum ada data.</p>
  return (
    <>
      <ul className="ad-bars" role="list">
        {shown.map((r) => (
          <li key={r.label}>
            <span className="ad-bar-name" title={r.label}>{r.label}</span>
            <span className="ad-bar-track"><i style={{ width: `${(r.value / top) * 100}%` }} /></span>
            <span className="ad-bar-val">{nf(r.value)}{unit}</span>
          </li>
        ))}
      </ul>
      {rows.length > maxRows && <p className="ad-muted">{rows.length - maxRows} lainnya tidak ditampilkan; lihat tabel.</p>}
      <Alt head={["Kategori", "Jumlah"]} rows={rows.map((r) => [r.label, r.value])} />
    </>
  )
}

/** Batang vertikal (mis. sebaran umur). Nilai tampil di atas tiap batang. */
export function ColumnChart({ rows, color = GREEN }: { rows: { label: string; value: number }[]; color?: string }) {
  const top = Math.max(1, ...rows.map((r) => r.value))
  const H = 170
  const W = 100 / Math.max(1, rows.length)
  if (!rows.some((r) => r.value)) return <p className="ad-empty">Belum ada data.</p>
  return (
    <>
      <svg viewBox={`0 0 100 ${H}`} preserveAspectRatio="none" className="ad-svgchart" role="img" aria-label={`Diagram batang: ${rows.map((r) => `${r.label} ${r.value}`).join(", ")}`} style={{ height: 180 }}>
        {[0.5, 1].map((t) => <line key={t} x1="0" x2="100" y1={H - t * (H - 18)} y2={H - t * (H - 18)} stroke="#e0e5e2" strokeWidth="0.3" vectorEffect="non-scaling-stroke" />)}
        {rows.map((r, i) => {
          const h = (r.value / top) * (H - 18)
          return <rect key={r.label} x={i * W + W * 0.18} y={H - h} width={W * 0.64} height={Math.max(h, r.value ? 1 : 0)} rx="0.8" fill={color}><title>{`${r.label}: ${nf(r.value)}`}</title></rect>
        })}
      </svg>
      <div className="ad-colaxis" style={{ gridTemplateColumns: `repeat(${rows.length}, 1fr)` }} aria-hidden="true">
        {rows.map((r) => <span key={r.label}><b>{nf(r.value)}</b>{r.label}</span>)}
      </div>
      <Alt head={["Kelompok umur", "Jumlah"]} rows={rows.map((r) => [r.label, r.value])} />
    </>
  )
}

/** Garis dengan area redup. Sumbu X: tanggal (awal, tengah, akhir). Sorot titik terdekat saat kursor/jari bergerak. */
export function LineChart({ points, label }: { points: { tgl: string; n: number }[]; label: string }) {
  const box = useRef<HTMLDivElement>(null)
  const [w, setW] = useState(600)
  const [hover, setHover] = useState<number | null>(null)
  useEffect(() => {
    if (!box.current) return
    const ro = new ResizeObserver(([e]) => setW(Math.max(240, e.contentRect.width)))
    ro.observe(box.current)
    return () => ro.disconnect()
  }, [])
  const H = 190, L = 30, R = 10, T = 14, B = 26
  const top = Math.max(4, ...points.map((p) => p.n))
  const tick = Math.ceil(top / 4)
  const yMax = tick * 4
  const x = (i: number) => L + (i * (w - L - R)) / Math.max(1, points.length - 1)
  const y = (v: number) => T + (1 - v / yMax) * (H - T - B)
  const path = points.map((p, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(p.n).toFixed(1)}`).join(" ")
  const area = `${path} L${x(points.length - 1).toFixed(1)},${y(0)} L${x(0)},${y(0)} Z`
  const fmtD = (iso: string) => new Date(iso + "T00:00:00").toLocaleDateString("id-ID", { day: "numeric", month: "short" })
  const total = points.reduce((a, p) => a + p.n, 0)
  const move = (e: React.PointerEvent<SVGSVGElement>) => {
    const r = e.currentTarget.getBoundingClientRect()
    const i = Math.round(((e.clientX - r.left - L) / (w - L - R)) * (points.length - 1))
    setHover(Math.min(points.length - 1, Math.max(0, i)))
  }
  const hp = hover !== null ? points[hover] : null
  return (
    <>
      <div ref={box} className="ad-linebox">
        <svg width="100%" height={H} viewBox={`0 0 ${w} ${H}`} role="img" aria-label={`${label}. Total ${total} dalam ${points.length} hari.`} onPointerMove={move} onPointerLeave={() => setHover(null)} style={{ touchAction: "pan-y" }}>
          {[0, 1, 2, 3, 4].map((t) => (
            <g key={t}>
              <line x1={L} x2={w - R} y1={y(t * tick)} y2={y(t * tick)} stroke="#e0e5e2" strokeWidth="1" />
              <text x={L - 6} y={y(t * tick) + 4} textAnchor="end" fontSize="11" fill="#66746c">{t * tick}</text>
            </g>
          ))}
          <path d={area} fill={GREEN} opacity="0.1" />
          <path d={path} fill="none" stroke={GREEN} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
          {[0, Math.floor((points.length - 1) / 2), points.length - 1].map((i) => (
            <text key={i} x={x(i)} y={H - 6} textAnchor={i === 0 ? "start" : i === points.length - 1 ? "end" : "middle"} fontSize="11" fill="#66746c">{fmtD(points[i].tgl)}</text>
          ))}
          {hp && hover !== null && (
            <>
              <line x1={x(hover)} x2={x(hover)} y1={T} y2={y(0)} stroke="#cbd3ce" />
              <circle cx={x(hover)} cy={y(hp.n)} r="4.5" fill="#fff" stroke={GREEN} strokeWidth="2" />
            </>
          )}
        </svg>
        {hp && hover !== null && (
          <div className="ad-tip" style={{ left: Math.min(w - 120, Math.max(0, x(hover) - 50)), top: 0 }}>
            <strong>{nf(hp.n)}</strong> · {fmtD(hp.tgl)}
          </div>
        )}
      </div>
      <Alt head={["Tanggal", "Data baru"]} rows={points.map((p) => [fmtD(p.tgl), p.n])} />
    </>
  )
}

/** Perbandingan dua bagian (laki-laki / perempuan): satu batang bertumpuk dengan label langsung. */
export function SplitBar({ a, b, labelA, labelB }: { a: number; b: number; labelA: string; labelB: string }) {
  const t = a + b
  if (!t) return null
  const pa = Math.round((a / t) * 100)
  return (
    <div className="ad-split" role="img" aria-label={`${labelA} ${a} (${pa}%), ${labelB} ${b} (${100 - pa}%)`}>
      <div className="ad-split-bar"><i style={{ width: `${pa}%`, background: GREEN }} /><i style={{ width: `${100 - pa}%`, background: BLUE }} /></div>
      <div className="ad-split-legend">
        <span><i style={{ background: GREEN }} />{labelA} <b>{nf(a)}</b> ({pa}%)</span>
        <span><i style={{ background: BLUE }} />{labelB} <b>{nf(b)}</b> ({100 - pa}%)</span>
      </div>
    </div>
  )
}
