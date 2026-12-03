import { useEffect, useMemo, useState } from "react"
import { api } from "../api"
import { fmt } from "../data"
import { can, type User } from "../store"
import { HBarChart, LineChart } from "./charts"
import { shiftDay, todayLocal, unique, useMyDesa } from "./shared"
import "./peran.css"

type Baris = { label: string; n: number }
type Data = {
  dari: string
  sampai: string
  tingkat: "kab" | "kec" | "desa"
  desa: { total: number; dikunjungi: number }
  relawan: { total: number; baru: number; perHari: { tgl: string; baru: number; total: number }[] }
  perWilayah: { kode: string; nama: string; relawan: number; baru: number; kunjungan: number; desa: number; desaDikunjungi: number }[]
  belumDikunjungi: { total: number; rows: { desa: string; nama: string; kecamatan: string; relawan: number }[] }
  penginput: { nama: string; relawan: number; beasiswa: number; kunjungan: number }[]
  kunjungan: { total: number; perTujuan: Baris[] }
  beasiswa: { total: number; baru: number; perJenjang: Baris[]; perStatus: Baris[]; perProgram: Baris[] }
}
const TINGKAT = { kab: "kabupaten/kota", kec: "kecamatan", desa: "desa/kelurahan" } as const
const PERIODE: [string, string, () => string][] = [
  ["30", "30 hari", () => shiftDay(todayLocal(), -29)],
  ["90", "90 hari", () => shiftDay(todayLocal(), -89)],
  ["tahun", "Tahun ini", () => `${todayLocal().slice(0, 4)}-01-01`],
]
const tgl = (iso: string) => new Date(iso + "T00:00:00").toLocaleDateString("id-ID", { day: "numeric", month: "long", year: "numeric" })

function Hitungan({ judul, rows }: { judul: string; rows: Baris[] }) {
  return (
    <table className="ad-dt">
      <thead><tr><th scope="col">{judul}</th><th scope="col" className="num">Orang</th></tr></thead>
      <tbody>
        {rows.length === 0 && <tr><td colSpan={2}>Belum ada data.</td></tr>}
        {rows.map((r) => <tr key={r.label}><td>{r.label}</td><td className="num">{fmt(r.n)}</td></tr>)}
      </tbody>
    </table>
  )
}

/** Laporan satu halaman yang bisa dicetak (atau disimpan PDF lewat dialog cetak). Hanya angka dan nama akun penginput. */
export default function Laporan({ user }: { user: User }) {
  const desa = useMyDesa(user)
  const [periode, setPeriode] = useState("90")
  const [dari, setDari] = useState(() => shiftDay(todayLocal(), -89))
  const [sampai, setSampai] = useState(todayLocal)
  const [kab, setKab] = useState("")
  const [kec, setKec] = useState("")
  const [d, setD] = useState<Data | null>(null)
  const [error, setError] = useState<string | null>(null)

  const kabs = useMemo(() => unique(desa ?? [], "kab"), [desa])
  const kecs = useMemo(() => unique((desa ?? []).filter((x) => x.kab === kab), "kec"), [desa, kab])

  useEffect(() => {
    let batal = false
    setD(null)
    api<Data>("GET", `/api/laporan?dari=${dari}&sampai=${sampai}&wilayah=${kec || kab}`).then(({ data }) => {
      if (batal) return
      setError(data.error ?? null)
      if (!data.error) setD(data)
    })
    return () => void (batal = true)
  }, [dari, sampai, kab, kec])

  if (!can(user, "laporan.lihat")) return <p className="ad-error">Akun Anda tidak boleh melihat laporan.</p>
  const wilayah = kec ? `Kecamatan ${kecs.find((k) => k.code === kec)?.label ?? ""}` : kab ? (kabs.find((k) => k.code === kab)?.label ?? "") : "seluruh wilayah akun"

  return (
    <div className="lp">
      <div className="ad-head">
        <h1 className="ad-title">Laporan</h1>
        <button className="ad-primary lp-layar" onClick={() => window.print()} disabled={!d}>Cetak / simpan PDF</button>
      </div>

      <div className="lp-saring lp-layar">
        <div className="ad-segment" role="group" aria-label="Periode">
          {PERIODE.map(([kode, label, mulai]) => (
            <button key={kode} aria-pressed={periode === kode} onClick={() => (setPeriode(kode), setDari(mulai()), setSampai(todayLocal()))}>{label}</button>
          ))}
        </div>
        <label>Dari <input type="date" value={dari} max={sampai} onChange={(e) => e.target.value && (setPeriode(""), setDari(e.target.value))} /></label>
        <label>Sampai <input type="date" value={sampai} min={dari} onChange={(e) => e.target.value && (setPeriode(""), setSampai(e.target.value))} /></label>
        <select aria-label="Kabupaten/kota" value={kab} onChange={(e) => (setKab(e.target.value), setKec(""))}>
          <option value="">Semua kabupaten/kota</option>
          {kabs.map((k) => <option key={k.code} value={k.code}>{k.label}</option>)}
        </select>
        <select aria-label="Kecamatan" value={kec} disabled={!kab} onChange={(e) => setKec(e.target.value)}>
          <option value="">Semua kecamatan</option>
          {kecs.map((k) => <option key={k.code} value={k.code}>{k.label}</option>)}
        </select>
      </div>

      {error && <p className="ad-error" role="alert">{error}</p>}
      {!d && !error && <p className="ad-muted">Menyusun laporan…</p>}
      {d && (
        <>
          <p className="lp-ringkas">
            Dari {tgl(d.dari)} sampai {tgl(d.sampai)} di {wilayah}: <b>{fmt(d.relawan.baru)}</b> relawan baru (total {fmt(d.relawan.total)}), <b>{fmt(d.kunjungan.total)}</b> kunjungan
            ke <b>{fmt(d.desa.dikunjungi)}</b> dari {fmt(d.desa.total)} desa/kelurahan.
          </p>

          <section>
            <h2>Pertumbuhan relawan</h2>
            <p className="ad-muted">Jumlah relawan terdata, menurut tanggal input.</p>
            {d.relawan.total === 0 ? <p className="ad-empty">Belum ada relawan.</p> : <LineChart points={d.relawan.perHari.map((p) => ({ tgl: p.tgl, n: p.total }))} label="Total relawan" />}
          </section>

          <section>
            <h2>Sebaran per {TINGKAT[d.tingkat]}</h2>
            <HBarChart rows={d.perWilayah.map((w) => ({ label: w.nama, value: w.relawan }))} max={12} />
            <div className="lp-gulir">
              <table className="ad-dt">
                <thead><tr><th scope="col">Wilayah</th><th scope="col" className="num">Relawan</th><th scope="col" className="num">Baru</th><th scope="col" className="num">Kunjungan</th><th scope="col" className="num">Desa dikunjungi</th></tr></thead>
                <tbody>
                  {d.perWilayah.map((w) => (
                    <tr key={w.kode}><td>{w.nama}</td><td className="num">{fmt(w.relawan)}</td><td className="num">{fmt(w.baru)}</td><td className="num">{fmt(w.kunjungan)}</td><td className="num">{fmt(w.desaDikunjungi)} / {fmt(w.desa)}</td></tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <section>
            <h2>Desa belum dikunjungi pada periode ini ({fmt(d.belumDikunjungi.total)})</h2>
            <p className="ad-muted">Diurutkan dari relawan terbanyak{d.belumDikunjungi.total > d.belumDikunjungi.rows.length ? `; ${d.belumDikunjungi.rows.length} pertama` : ""}.</p>
            <div className="lp-gulir">
              <table className="ad-dt">
                <thead><tr><th scope="col">Desa/kelurahan</th><th scope="col">Kecamatan</th><th scope="col" className="num">Relawan</th></tr></thead>
                <tbody>
                  {d.belumDikunjungi.rows.map((r) => <tr key={r.desa}><td>{r.nama}</td><td>{r.kecamatan}</td><td className="num">{fmt(r.relawan)}</td></tr>)}
                </tbody>
              </table>
            </div>
          </section>

          <div className="lp-dua">
            <section>
              <h2>Tujuan kunjungan</h2>
              <HBarChart rows={d.kunjungan.perTujuan.map((r) => ({ label: r.label, value: r.n }))} />
            </section>
            <section>
              <h2>Kinerja penginput</h2>
              <div className="lp-gulir">
                <table className="ad-dt">
                  <thead><tr><th scope="col">Akun</th><th scope="col" className="num">Relawan</th><th scope="col" className="num">Beasiswa</th><th scope="col" className="num">Kunjungan</th></tr></thead>
                  <tbody>
                    {d.penginput.length === 0 && <tr><td colSpan={4}>Belum ada input pada periode ini.</td></tr>}
                    {d.penginput.map((p) => <tr key={p.nama}><td>{p.nama}</td><td className="num">{fmt(p.relawan)}</td><td className="num">{fmt(p.beasiswa)}</td><td className="num">{fmt(p.kunjungan)}</td></tr>)}
                  </tbody>
                </table>
              </div>
            </section>
          </div>

          <section>
            <h2>Penerima beasiswa</h2>
            <p>{fmt(d.beasiswa.total)} terdata, {fmt(d.beasiswa.baru)} di antaranya baru pada periode ini.</p>
            <div className="lp-tiga">
              <Hitungan judul="Jenjang" rows={d.beasiswa.perJenjang} />
              <Hitungan judul="Status" rows={d.beasiswa.perStatus} />
              <Hitungan judul="Program" rows={d.beasiswa.perProgram} />
            </div>
          </section>
        </>
      )}
    </div>
  )
}
