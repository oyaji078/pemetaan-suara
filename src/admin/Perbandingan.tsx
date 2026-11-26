import { useMemo } from "react"
import { fmt, statsFor, type Desa } from "../data"
import type { Ringkas } from "../../shared/kunjungan.ts"
import penduduk from "../../shared/penduduk.json"
import { unique } from "./shared"

// per 10.000: penerima beasiswa jauh lebih jarang dari 1 per 1.000, jadi per 1.000 selalu tampil 0,0x dan tak terbaca
const rasio = (n: number, pop: number) => (pop ? (n / pop) * 10000 : 0)
const dec = (n: number) => n.toLocaleString("id-ID", { maximumFractionDigits: 2 })

/** Batang horizontal satu seri: satu warna (tanpa legenda), nilai di ujung batang, daftar biasa sehingga terbaca pembaca layar. */
export function Bars({ rows, format = fmt }: { rows: { name: string; value: number }[]; format?: (n: number) => string }) {
  const max = Math.max(0, ...rows.map((r) => r.value)) || 1
  return (
    <ul className="ad-bars">
      {rows.map((r) => (
        <li key={r.name} title={`${r.name}: ${format(r.value)}`}>
          <span className="ad-bar-name">{r.name}</span>
          <span className="ad-bar-track">
            <i style={{ width: `${(r.value / max) * 100}%` }} />
          </span>
          <span className="ad-bar-val">{format(r.value)}</span>
        </li>
      ))}
    </ul>
  )
}

/**
 * Data yang sudah diinput dibanding jumlah penduduk per kabupaten/kota (BPS, tingkat kabupaten saja).
 * Penyebutnya jumlah penduduk SELURUHNYA, bukan hanya usia sekolah, jadi rasionya untuk membandingkan antar kabupaten.
 */
export default function Perbandingan({ desa, ring }: { desa: Desa[]; ring: Map<string, Ringkas> | null }) {
  const rows = useMemo(
    () =>
      unique(desa, "kab").flatMap(({ code, label }) => {
        const pop = (penduduk.kab as Record<string, { proy2025: number }>)[code]?.proy2025
        if (!pop) return []
        const own = desa.filter((d) => d.kab === code)
        let penerima = 0
        let dikunjungi = 0
        for (const d of own) {
          const r = ring?.get(d.code)
          penerima += r?.penerima ?? 0
          if (r && r.kunjungan > 0) dikunjungi++
        }
        return [{ code, nama: label, pop, penerima, perSeribu: rasio(penerima, pop), desaTotal: own.length, dikunjungi, orang: statsFor(code)?.total ?? 0 }]
      }),
    [desa, ring],
  )
  if (!rows.length) return null
  const sum = (k: "pop" | "penerima" | "desaTotal" | "dikunjungi" | "orang") => rows.reduce((n, r) => n + r[k], 0)

  return (
    <section className="ad-card glass ad-compare">
      <h2>Dibanding jumlah penduduk</h2>
      <p className="ad-muted">Data yang sudah diinput di tiap kabupaten/kota, dibandingkan dengan jumlah penduduknya.</p>

      {rows.length > 1 && (
        <>
          <h3>Penerima beasiswa per 10.000 penduduk</h3>
          <Bars rows={[...rows].sort((a, b) => b.perSeribu - a.perSeribu).map((r) => ({ name: r.nama, value: r.perSeribu }))} format={dec} />
        </>
      )}

      <div className="ad-tablewrap">
        <table className="ad-table">
          <caption className="ad-sr">Perbandingan data terinput dengan jumlah penduduk per kabupaten/kota</caption>
          <thead>
            <tr>
              <th scope="col">Kabupaten/kota</th>
              <th scope="col">Penduduk 2025</th>
              <th scope="col">Penerima</th>
              <th scope="col">Per 10.000</th>
              <th scope="col">Desa dikunjungi</th>
              <th scope="col">Pendukung</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.code}>
                <th scope="row">{r.nama}</th>
                <td>{fmt(r.pop)}</td>
                <td>{fmt(r.penerima)}</td>
                <td>{dec(r.perSeribu)}</td>
                <td>{fmt(r.dikunjungi)} / {fmt(r.desaTotal)}</td>
                <td>{r.orang ? fmt(r.orang) : "–"}</td>
              </tr>
            ))}
          </tbody>
          {rows.length > 1 && (
            <tfoot>
              <tr>
                <th scope="row">Jumlah</th>
                <td>{fmt(sum("pop"))}</td>
                <td>{fmt(sum("penerima"))}</td>
                <td>{dec(rasio(sum("penerima"), sum("pop")))}</td>
                <td>{fmt(sum("dikunjungi"))} / {fmt(sum("desaTotal"))}</td>
                <td>{sum("orang") ? fmt(sum("orang")) : "–"}</td>
              </tr>
            </tfoot>
          )}
        </table>
      </div>

      <p className="ad-muted ad-source">
        Penduduk: <a href={penduduk.sumber.proy2025.url} target="_blank" rel="noopener noreferrer">BPS Provinsi NTB</a>, {penduduk.sumber.proy2025.keterangan}; dibulatkan ke ratusan jiwa, jadi jumlah baris bisa berbeda ±100 dari total BPS. Hasil Sensus Penduduk 2020: NTB{" "}
        {fmt(penduduk.totalNtb.sp2020)} jiwa (<a href={penduduk.sumber.sp2020.url} target="_blank" rel="noopener noreferrer">tabel</a>). Rasio memakai seluruh penduduk, bukan hanya usia sekolah. Data tingkat kecamatan/desa belum tersedia. Angka diambil {penduduk.diambil}.
      </p>
    </section>
  )
}
