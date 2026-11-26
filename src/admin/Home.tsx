import { useEffect, useMemo, useState, type ReactNode } from "react"
import { api } from "../api"
import { useRingkas } from "../components/Linimasa"
import { fmt } from "../data"
import { ROLE_LABEL, can, useStore, type Role, type User } from "../store"
import type { Kunjungan } from "../../shared/kunjungan.ts"
import Perbandingan from "./Perbandingan"
import { ChartCard, ColumnChart, HBarChart, LineChart, SplitBar } from "./charts"
import { goto, shiftDay, todayLocal, unique, useMyDesa } from "./shared"

type PenSum = { total: number; perJenjang: Record<string, number> }
type Stat = { total: number; tingkat: "kab" | "kec" | "desa" | "rt"; perWilayah: { kode: string; nama: string; n: number }[]; perUmur: { label: string; n: number }[]; jk: { L: number; P: number }; perHari: { tgl: string; n: number }[] }
const TINGKAT = { kab: "kabupaten/kota", kec: "kecamatan", desa: "desa/kelurahan", rt: "RT" } as const
type Sorotan = { nikBuka: { nama: string; n: number }[]; loginGagal: { nama: string; n: number }[]; terkunci: number }
const JENJANG = ["SD", "SMP", "SMA", "SMK", "Kuliah", "-"]
const PERAN_AKUN: Role[] = ["admin", "koor_kec", "koor_desa", "pengamat"]
const tgl = (iso: string) => new Date(iso + "T00:00:00").toLocaleDateString("id-ID", { day: "numeric", month: "short" })

/** Satu kartu KPI: ukuran sama di semua peran (angka, label, keterangan, tautan). */
function Kpi({ label, nilai, ket, to }: { label: string; nilai: ReactNode; ket: ReactNode; to: string }) {
  return (
    <a className="ad-kpi" href={to}>
      <span>{label}</span>
      <b>{nilai}</b>
      <small>{ket}</small>
    </a>
  )
}

export default function Home({ user }: { user: User }) {
  const { orang } = useStore()
  const desa = useMyDesa(user)
  const ring = useRingkas(true)
  const [pen, setPen] = useState<PenSum | null>(null)
  const [recent, setRecent] = useState<{ rows: Kunjungan[]; bulanIni: number } | null>(null)
  const [akun, setAkun] = useState<{ perPeran: Record<string, number>; desaTerisi: Record<string, string> } | null>(null)
  const [sorot, setSorot] = useState<Sorotan | null>(null)
  const [jenisGrafik, setJenisGrafik] = useState<"pendukung" | "beasiswa">("pendukung")
  const [stat, setStat] = useState<Stat | null>(null)
  const kelolaAkun = can(user, "akun.kelola")
  const lihatLog = user.role === "superadmin" || can(user, "log.lihat")

  useEffect(() => {
    let live = true
    Promise.all([
      api<PenSum>("GET", "/api/ringkas/penerima"),
      api<{ rows: Kunjungan[] }>("GET", "/api/kunjungan?limit=5"),
      api<{ total: number }>("GET", `/api/kunjungan?dari=${shiftDay(todayLocal(), -30)}&limit=1`),
    ]).then(([p, r, m]) => {
      if (!live) return
      if (!p.data.error) setPen(p.data)
      if (!r.data.error && !m.data.error) setRecent({ rows: r.data.rows, bulanIni: m.data.total })
    })
    if (kelolaAkun)
      Promise.all([...PERAN_AKUN.map((r) => api<{ total: number }>("GET", `/api/akun?role=${r}&aktif=1&limit=1`)), api<{ desa: Record<string, string> }>("GET", "/api/akun/terisi")]).then((rs) => {
        if (!live) return
        const perPeran: Record<string, number> = {}
        PERAN_AKUN.forEach((r, i) => (perPeran[r] = (rs[i].data as { total?: number }).total ?? 0))
        setAkun({ perPeran, desaTerisi: (rs[PERAN_AKUN.length].data as { desa?: Record<string, string> }).desa ?? {} })
      })
    if (lihatLog) api<Sorotan>("GET", "/api/log/sorotan").then(({ status, data }) => live && status === 200 && setSorot(data as Sorotan))
    return () => {
      live = false
    }
  }, [kelolaAkun, lihatLog])

  useEffect(() => {
    let live = true
    setStat(null)
    api<Stat>("GET", `/api/statistik?jenis=${jenisGrafik}`).then(({ status, data }) => live && status === 200 && setStat(data as Stat))
    return () => {
      live = false
    }
  }, [jenisGrafik])

  const names = useMemo(() => new Map((desa ?? []).map((d) => [d.code, d.name])), [desa])
  if (desa === undefined) return <p className="ad-muted">Memuat…</p>
  if (desa === null) return <p className="ad-error">Daftar desa gagal dimuat. Muat ulang halaman.</p>

  const orangDesa = desa.filter((d) => orang[d.code])
  const orangTotal = orangDesa.reduce((n, d) => n + orang[d.code], 0)
  const visited = ring ? desa.filter((d) => (ring.get(d.code)?.kunjungan ?? 0) > 0).length : 0
  const kontak = ring ? [...ring.values()].reduce((n, r) => n + r.kontak, 0) : 0
  const area = user.role === "superadmin" ? "Seluruh Nusa Tenggara Barat" : unique(desa, "kab").map((k) => k.label).join(", ")
  const tanpaAkun = akun ? desa.filter((d) => !akun.desaTerisi[d.code]) : []

  return (
    <>
      <h1 className="ad-title">{user.role === "koor_desa" ? "Desa saya" : `Halo, ${user.nama}`}</h1>
      <p className="ad-muted">{ROLE_LABEL[user.role]} · {area}</p>

      <div className="ad-kpis">
        <Kpi label="Penerima beasiswa" nilai={pen ? fmt(pen.total) : "…"} ket="terdata" to="#/panel/penerima" />
        <Kpi label="Daerah dikunjungi" nilai={ring ? fmt(visited) : "…"} ket={`dari ${fmt(desa.length)} desa/kelurahan`} to="#/panel/kunjungan" />
        <Kpi label="Pendukung" nilai={fmt(orangTotal)} ket={`di ${fmt(orangDesa.length)} dari ${fmt(desa.length)} desa`} to="#/panel/orang" />
        <Kpi label="Kontak person" nilai={ring ? fmt(kontak) : "…"} ket="tersimpan" to="#/panel/kunjungan/kontak" />
      </div>

      <ChartCard
        title={`Grafik ${jenisGrafik === "pendukung" ? "pendukung" : "penerima beasiswa"}`}
        sub="Dihitung dari data yang sudah terinput di wilayah Anda. Umur dan jenis kelamin dibaca dari NIK."
        actions={
          <div className="ad-segment" role="group" aria-label="Jenis data grafik">
            <button aria-pressed={jenisGrafik === "pendukung"} onClick={() => setJenisGrafik("pendukung")}>Pendukung</button>
            <button aria-pressed={jenisGrafik === "beasiswa"} onClick={() => setJenisGrafik("beasiswa")}>Penerima beasiswa</button>
          </div>
        }
      >
        {!stat ? <p className="ad-muted">Memuat…</p> : stat.total === 0 ? <p className="ad-empty">Belum ada data. Grafik muncul setelah data diinput.</p> : (
          <div className="ad-chartgrid">
            <ChartCard title="Data baru per hari" sub="30 hari terakhir"><LineChart points={stat.perHari} label="Data baru per hari" /></ChartCard>
            <ChartCard title="Sebaran umur" sub={`${fmt(stat.total)} orang`}>
              <ColumnChart rows={stat.perUmur.map((u) => ({ label: u.label, value: u.n }))} />
              <SplitBar a={stat.jk.L} b={stat.jk.P} labelA="Laki-laki" labelB="Perempuan" />
            </ChartCard>
            <ChartCard title={`Per ${TINGKAT[stat.tingkat]}`} sub={stat.perWilayah.length > 10 ? "10 terbanyak" : undefined}>
              <HBarChart rows={stat.perWilayah.map((w) => ({ label: w.nama, value: w.n }))} max={10} />
            </ChartCard>
            {jenisGrafik === "beasiswa" && pen && pen.total > 0 && (
              <ChartCard title="Per jenjang"><HBarChart rows={JENJANG.filter((j) => pen.perJenjang[j]).map((j) => ({ label: j === "-" ? "Belum diisi" : j, value: pen.perJenjang[j] }))} /></ChartCard>
            )}
          </div>
        )}
      </ChartCard>

      <div className="ad-cards">
        <section className="ad-card glass">
          <h2>Kunjungan terbaru</h2>
          <p className="ad-muted">{recent ? `${fmt(recent.bulanIni)} kunjungan dalam 30 hari terakhir` : "Memuat…"}</p>
          {recent && recent.rows.length > 0 && (
            <ul className="ad-recent">
              {recent.rows.map((k) => (
                <li key={k.id}><strong>{tgl(k.tanggal)}</strong> {names.get(k.desa) ?? k.desa} <small>· {k.tujuan}</small></li>
              ))}
            </ul>
          )}
          <div className="ad-actions">
            {can(user, "tulis") && <button className="ad-secondary" onClick={() => goto("#/panel/kunjungan")}>Catat kunjungan</button>}
            <a className="ad-secondary" href="#/linimasa">Linimasa di peta</a>
          </div>
        </section>

        {kelolaAkun && (
          <section className="ad-card glass">
            <h2>Akun di wilayah Anda</h2>
            {akun ? (
              <>
                <ul className="ad-recent">
                  {PERAN_AKUN.filter((r) => akun.perPeran[r] > 0 || (user.role === "superadmin" && r !== "pengamat")).map((r) => (
                    <li key={r}><strong>{akun.perPeran[r]}</strong> {ROLE_LABEL[r]}</li>
                  ))}
                </ul>
                {tanpaAkun.length > 0 && <p className="ad-warn">{fmt(tanpaAkun.length)} dari {fmt(desa.length)} desa belum punya koordinator desa.</p>}
              </>
            ) : <p className="ad-muted">Memuat…</p>}
            <button className="ad-secondary" onClick={() => goto("#/panel/akun")}>Kelola akun</button>
          </section>
        )}

        {sorot && (
          <section className="ad-card glass">
            <h2>Sorotan keamanan (24 jam)</h2>
            {sorot.nikBuka.length === 0 && sorot.loginGagal.length === 0 && sorot.terkunci === 0 ? (
              <p className="ad-muted">Tidak ada yang mencolok.</p>
            ) : (
              <ul className="ad-recent">
                {sorot.nikBuka.slice(0, 3).map((r) => <li key={"n" + r.nama}><strong>{r.n}×</strong> {r.nama} membuka NIK utuh</li>)}
                {sorot.loginGagal.slice(0, 3).map((r) => <li key={"g" + r.nama}><strong>{r.n}×</strong> gagal masuk: {r.nama}</li>)}
                {sorot.terkunci > 0 && <li><strong>{sorot.terkunci}</strong> akun terkunci</li>}
              </ul>
            )}
            <button className="ad-secondary" onClick={() => goto("#/panel/log")}>Buka log aktivitas</button>
          </section>
        )}
      </div>

      {user.role !== "koor_desa" && <Perbandingan desa={desa} ring={ring} />}
    </>
  )
}
