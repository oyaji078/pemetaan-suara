import { useEffect, useRef, useState, type ReactNode } from "react"

// Komponen tampilan bersama panel: tabel data, paging, lencana, dialog. Semua lencana berwarna selalu disertai teks (bukan warna saja).

export type Col<T> = { key: string; head: ReactNode; cell: (row: T) => ReactNode; className?: string; num?: boolean }

/** Tabel data. `rowTone` memberi warna baris (oranye/biru/merah) menurut maknanya; tabel bisa digulir ke samping di layar sempit. */
export function DataTable<T>({ cols, rows, rowKey, rowTone, caption, loading, empty, onRowClick }: {
  onRowClick?: (r: T) => void
  cols: Col<T>[]
  rows: T[]
  rowKey: (r: T) => string
  rowTone?: (r: T) => "orange" | "blue" | "red" | "off" | undefined
  caption: string
  loading?: boolean
  empty?: ReactNode
}) {
  if (!loading && rows.length === 0) return <div className="ad-empty">{empty ?? "Tidak ada data."}</div>
  return (
    <div className="ad-tablewrap" aria-busy={loading}>
      <table className="ad-dt">
        <caption className="ad-sr">{caption}</caption>
        <thead>
          <tr>
            {cols.map((c) => (
              <th key={c.key} scope="col" className={[c.num ? "num" : "", c.className ?? ""].join(" ").trim() || undefined}>{c.head}</th>
            ))}
          </tr>
        </thead>
        <tbody style={loading ? { opacity: 0.5 } : undefined}>
          {rows.map((r) => {
            const tone = rowTone?.(r)
            return (
              <tr
                key={rowKey(r)}
                className={[tone ? `row-${tone}` : "", onRowClick ? "clickable" : ""].join(" ").trim() || undefined}
                tabIndex={onRowClick ? 0 : undefined}
                onClick={onRowClick ? (e) => !(e.target as HTMLElement).closest("button, a, input, select, label") && onRowClick(r) : undefined}
                onKeyDown={onRowClick ? (e) => e.key === "Enter" && e.currentTarget === e.target && onRowClick(r) : undefined}
              >
                {cols.map((c) => (
                  <td key={c.key} className={[c.num ? "num" : "", c.className ?? ""].join(" ").trim() || undefined}>{c.cell(r)}</td>
                ))}
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}

const pagesAround = (page: number, last: number): (number | "…")[] => {
  const set = new Set([1, last, page - 1, page, page + 1].filter((p) => p >= 1 && p <= last))
  const sorted = [...set].sort((a, b) => a - b)
  return sorted.flatMap((p, i) => (i && p - sorted[i - 1] > 1 ? (["…", p] as const) : [p]))
}

/** Paging: "1–25 dari 120", nomor halaman, dan pilihan baris per halaman. `page` mulai dari 1. */
export function Pager({ total, page, per, onPage, onPer, pers = [10, 25, 50, 100] }: { total: number; page: number; per: number; onPage: (p: number) => void; onPer?: (n: number) => void; pers?: number[] }) {
  const last = Math.max(1, Math.ceil(total / per))
  if (total === 0) return null
  const from = (page - 1) * per + 1
  const to = Math.min(total, page * per)
  return (
    <nav className="ad-pager" aria-label="Halaman data">
      <span>
        {from.toLocaleString("id-ID")}–{to.toLocaleString("id-ID")} dari {total.toLocaleString("id-ID")}
        {onPer && (
          <>
            {" · "}
            <label className="ad-inline" style={{ display: "inline-flex" }}>
              <span className="ad-sr">Baris per halaman</span>
              <select value={per} onChange={(e) => onPer(Number(e.target.value))} aria-label="Baris per halaman">
                {pers.map((n) => <option key={n} value={n}>{n} baris</option>)}
              </select>
            </label>
          </>
        )}
      </span>
      <div className="ad-pages">
        <button type="button" onClick={() => onPage(page - 1)} disabled={page <= 1} aria-label="Halaman sebelumnya">‹</button>
        {pagesAround(page, last).map((p, i) =>
          p === "…" ? <span key={`e${i}`} aria-hidden="true">…</span> : (
            <button type="button" key={p} onClick={() => onPage(p)} aria-current={p === page ? "page" : undefined} aria-label={`Halaman ${p}`}>{p}</button>
          ),
        )}
        <button type="button" onClick={() => onPage(page + 1)} disabled={page >= last} aria-label="Halaman berikutnya">›</button>
      </div>
    </nav>
  )
}

export const Badge = ({ tone, children, title }: { tone?: "green" | "orange" | "blue" | "red"; children: ReactNode; title?: string }) => (
  <span className={`ad-badge ${tone ?? ""}`} title={title}>{children}</span>
)

/** Kelengkapan isian: batang kecil + angka. */
export const Meter = ({ persen, title }: { persen: number; title?: string }) => (
  <span className={`ad-meter ${persen < 60 ? "low" : ""}`} title={title}>
    <i style={{ ["--v" as string]: `${persen}%` }} />
    {persen}%
  </span>
)

/** Dialog modal: Esc menutup, fokus awal ke isian/tombol pertama. Dipakai untuk konfirmasi hapus dan alasan penolakan. */
export function Dialog({ title, children, onClose, actions }: { title: string; children: ReactNode; onClose: () => void; actions: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    ref.current?.querySelector<HTMLElement>("textarea, input, button")?.focus()
    const k = (e: KeyboardEvent) => e.key === "Escape" && onClose()
    window.addEventListener("keydown", k)
    return () => window.removeEventListener("keydown", k)
  }, [onClose])
  return (
    <div className="ad-dialog-scrim" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="ad-dialog" role="dialog" aria-modal="true" aria-labelledby="dlg-t" ref={ref}>
        <h2 id="dlg-t">{title}</h2>
        {children}
        <div className="ad-actions">{actions}</div>
      </div>
    </div>
  )
}

/** Konfirmasi tindakan (hapus, nonaktifkan…). Mengembalikan fungsi `tanya` yang menampilkan dialog dan menjalankan `aksi` bila disetujui. */
export function useConfirm() {
  const [state, setState] = useState<{ judul: string; isi: ReactNode; ok: string; bahaya?: boolean; aksi: () => void } | null>(null)
  const dialog = state && (
    <Dialog
      title={state.judul}
      onClose={() => setState(null)}
      actions={
        <>
          <button className="ad-secondary" onClick={() => setState(null)}>Batal</button>
          <button className={state.bahaya ? "ad-danger" : "ad-primary"} onClick={() => (state.aksi(), setState(null))}>{state.ok}</button>
        </>
      }
    >
      <p className="ad-muted">{state.isi}</p>
    </Dialog>
  )
  return { tanya: (judul: string, isi: ReactNode, ok: string, aksi: () => void, bahaya = false) => setState({ judul, isi, ok, aksi, bahaya }), dialog }
}

/** Dialog isian teks (alasan penolakan). */
export function usePrompt() {
  const [state, setState] = useState<{ judul: string; label: string; ok: string; aksi: (v: string) => void } | null>(null)
  const [v, setV] = useState("")
  const dialog = state && (
    <Dialog
      title={state.judul}
      onClose={() => setState(null)}
      actions={
        <>
          <button className="ad-secondary" onClick={() => setState(null)}>Batal</button>
          <button className="ad-primary" disabled={v.trim().length < 3} onClick={() => (state.aksi(v.trim()), setState(null))}>{state.ok}</button>
        </>
      }
    >
      <label className="ad-muted" htmlFor="dlg-in">{state.label}</label>
      <textarea id="dlg-in" value={v} onChange={(e) => setV(e.target.value)} maxLength={255} />
    </Dialog>
  )
  return { minta: (judul: string, label: string, ok: string, aksi: (v: string) => void) => (setV(""), setState({ judul, label, ok, aksi })), dialog }
}

/** Panel rincian dari kanan (layar penuh di ponsel). Esc atau klik di luar menutup. */
export function Drawer({ title, sub, onClose, children, footer }: { title: string; sub?: ReactNode; onClose: () => void; children: ReactNode; footer?: ReactNode }) {
  const ref = useRef<HTMLElement>(null)
  useEffect(() => {
    ref.current?.focus()
    const k = (e: KeyboardEvent) => e.key === "Escape" && onClose()
    window.addEventListener("keydown", k)
    return () => window.removeEventListener("keydown", k)
  }, [onClose])
  return (
    <div className="ad-drawer-scrim" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <aside className="ad-drawer" role="dialog" aria-modal="true" aria-label={title} tabIndex={-1} ref={ref}>
        <header>
          <div>
            <h2>{title}</h2>
            {sub && <p className="ad-muted">{sub}</p>}
          </div>
          <button className="ad-iconbtn" onClick={onClose} aria-label="Tutup rincian">✕</button>
        </header>
        <div className="ad-drawer-body">{children}</div>
        {footer && <footer>{footer}</footer>}
      </aside>
    </div>
  )
}

/** Daftar "label: nilai" untuk isi Drawer. Nilai kosong ditampilkan sebagai tanda strip. */
export function Rincian({ judul, items }: { judul?: string; items: [string, ReactNode][] }) {
  return (
    <section className="ad-rincian">
      {judul && <h3>{judul}</h3>}
      <dl>
        {items.map(([k, v]) => (
          <div key={k}>
            <dt>{k}</dt>
            <dd>{v === "" || v === null || v === undefined ? <span className="ad-muted">–</span> : v}</dd>
          </div>
        ))}
      </dl>
    </section>
  )
}
