// Beranda Koordinator Desa: dipakai di lapangan lewat ponsel. Tombol besar dulu, lalu apa yang baru masuk.
import { useEffect, useState } from "react"
import { api } from "../api"
import { Icon, type IconName } from "../Icon"
import { useRingkas } from "../components/Linimasa"
import { fmt } from "../data"
import { can, useStore, type User } from "../store"
import type { Penerima } from "../../shared/penerima.ts"
import PetaWilayah from "./PetaWilayah"
import { unique, useMyDesa, waktuRelatif } from "./shared"
import "./peran.css"

type Stat = { total: number; perHari: { tgl: string; n: number }[]; perWilayah: { kode: string; nama: string; n: number }[] }
const tgl = (iso: string) => new Date(iso + "T00:00:00").toLocaleDateString("id-ID", { day: "numeric", month: "long" })

export default function HomeDesa({ user }: { user: User }) {
  const { orang } = useStore()
  const desa = useMyDesa(user)
  const ring = useRingkas(true)
  const [stat, setStat] = useState<Stat | null>(null)
  const [terbaru, setTerbaru] = useState<Penerima[] | null>(null)
  useEffect(() => {
    api<Stat>("GET", "/api/statistik?jenis=pendukung").then(({ status, data }) => status === 200 && setStat(data as Stat))
    api<{ rows: Penerima[] }>("GET", "/api/penerima?jenis=pendukung&limit=6").then(({ data }) => setTerbaru(data.rows ?? []))
  }, [])

  if (!desa) return <p className="ad-muted">Memuat…</p>
  const total = desa.reduce((n, d) => n + (orang[d.code] ?? 0), 0)
  const minggu = stat?.perHari.slice(-7).reduce((n, p) => n + p.n, 0)
  const nama = new Map(desa.map((d) => [d.code, d.name]))
  const terakhir = ring ? desa.map((d) => ring.get(d.code)?.terakhir ?? "").sort().at(-1) : ""
  const aksi: [string, IconName, string][] = [
    ["#/panel/orang", "users", "Relawan"],
    ["#/panel/penerima", "graduation", "Beasiswa"],
    ["#/panel/kunjungan", "calendar", "Kunjungan"],
    ["#/linimasa", "route", "Peta kunjungan"],
  ]
  const puncak = Math.max(1, ...(stat?.perWilayah.map((w) => w.n) ?? []))

  return (
    <div className="ds">
      <header className="ds-kepala">
        <p>Halo, {user.nama}</p>
        <h1>{desa.map((d) => d.name).join(" dan ")}</h1>
        <p className="ds-letak">Kecamatan {unique(desa, "kec").map((k) => k.label).join(", ")}, {unique(desa, "kab").map((k) => k.label).join(", ")}</p>
        <div className="ds-angka">
          <p><b>{fmt(total)}</b>relawan terdata</p>
          <p><b>{minggu === undefined ? "…" : `+${fmt(minggu)}`}</b>7 hari terakhir</p>
        </div>
      </header>

      <nav className="ds-aksi" aria-label="Tindakan">
        {aksi.map(([ke, ikon, label]) => (
          <a key={ke} href={ke}><Icon name={ikon} size={30} />{label}</a>
        ))}
      </nav>
      {!can(user, "tulis") && <p className="ad-muted">Akun Anda hanya bisa melihat.</p>}
      <p className="ds-kunjungan">{terakhir ? `Kunjungan terakhir dicatat ${tgl(terakhir)}.` : "Belum ada kunjungan yang dicatat di desa Anda."}</p>

      <section>
        <h2>Wilayah saya</h2>
        <PetaWilayah desa={desa} sls warna={() => "#6c7bd0"} info={() => []} />
      </section>

      <section>
        <h2>Terakhir ditambahkan</h2>
        {!terbaru ? <p className="ad-muted">Memuat…</p> : terbaru.length === 0 ? <p className="ad-empty">Belum ada relawan. Tekan Relawan untuk menambah yang pertama.</p> : (
          <ul className="ds-daftar">
            {terbaru.map((p) => (
              <li key={p.id}>
                <strong>{p.nama}</strong>
                <span>{nama.get(p.desa) ?? "Luar desa Anda"}{p.rt && `, RT ${p.rt}`}</span>
                <small>{waktuRelatif(p.diubah)}</small>
              </li>
            ))}
          </ul>
        )}
      </section>

      {stat && stat.perWilayah.length > 0 && (
        <section>
          <h2>{desa.length > 1 ? "Per desa" : "Per RT"}</h2>
          <ul className="ds-rt">
            {stat.perWilayah.map((w) => (
              <li key={w.kode}>
                <span>{w.nama}</span>
                <span aria-hidden="true"><i style={{ width: `${(w.n / puncak) * 100}%` }} /></span>
                <b>{fmt(w.n)}</b>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  )
}
