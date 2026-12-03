// Beranda Koordinator Kecamatan: papan desa. Satu petak per desa, yang paling perlu didatangi di depan.
import { useEffect, useState } from "react"
import { api } from "../api"
import { useRingkas } from "../components/Linimasa"
import { fmt } from "../data"
import { can, useStore, type User } from "../store"
import PetaWilayah from "./PetaWilayah"
import { shiftDay, todayLocal, unique, useMyDesa } from "./shared"
import "./peran.css"

// Sama dengan warna petak di peran.css.
const WARNA: Record<string, string> = { belum: "#b4352c", lama: "#c98a12", baru: "#1f7a55" }
const tgl = (iso: string) => new Date(iso + "T00:00:00").toLocaleDateString("id-ID", { day: "numeric", month: "short" })

export default function HomeKecamatan({ user }: { user: User }) {
  const { orang } = useStore()
  const desa = useMyDesa(user)
  const ring = useRingkas(true)
  const [koor, setKoor] = useState<Record<string, string> | null>(null)
  const kelola = can(user, "akun.kelola")
  useEffect(() => {
    if (kelola) api<{ desa: Record<string, string> }>("GET", "/api/akun/terisi").then(({ data }) => setKoor(data.desa ?? null))
  }, [kelola])

  if (!desa || !ring) return <p className="ad-muted">Memuat…</p>
  const batas = shiftDay(todayLocal(), -30)
  const petak = desa
    .map((d) => {
      const r = ring.get(d.code)
      const terakhir = r?.terakhir ?? ""
      return { ...d, relawan: orang[d.code] ?? 0, penerima: r?.penerima ?? 0, terakhir, keadaan: !terakhir ? "belum" : terakhir >= batas ? "baru" : "lama" }
    })
    .sort((a, b) => a.terakhir.localeCompare(b.terakhir) || a.relawan - b.relawan || a.name.localeCompare(b.name))
  const puncak = Math.max(1, ...petak.map((p) => p.relawan))
  const jumlah = (k: string) => petak.filter((p) => p.keadaan === k).length
  const totalRelawan = petak.reduce((n, p) => n + p.relawan, 0)
  const tanpaKoor = koor ? petak.filter((p) => !koor[p.code]) : []
  const kecamatan = unique(desa, "kec").map((k) => k.label).join(", ")
  const kabupaten = unique(desa, "kab").map((k) => k.label).join(", ")
  const perDesa = new Map(petak.map((p) => [p.code, p]))

  return (
    <div className="kc">
      <header className="kc-kepala">
        <h1>Kecamatan {kecamatan}</h1>
        <p className="kc-kab">{kabupaten}</p>
        <p>
          <b>{fmt(totalRelawan)}</b> relawan di <b>{fmt(petak.length)}</b> desa. {jumlah("belum") > 0 ? <><b>{jumlah("belum")}</b> desa belum pernah dikunjungi.</> : "Semua desa sudah pernah dikunjungi."}
        </p>
        <nav aria-label="Tindakan">
          {can(user, "tulis") && <a href="#/panel/kunjungan">Catat kunjungan</a>}
          {can(user, "tulis") && <a href="#/panel/orang">Tambah relawan</a>}
          {kelola && <a href="#/panel/akun">Akun desa</a>}
          <a href="#/linimasa">Linimasa di peta</a>
          {can(user, "laporan.lihat") && <a href="#/panel/laporan">Laporan</a>}
        </nav>
      </header>

      {tanpaKoor.length > 0 && (
        <p className="ad-warn">Belum ada koordinator desa di {tanpaKoor.slice(0, 5).map((p) => p.name).join(", ")}{tanpaKoor.length > 5 && ` dan ${tanpaKoor.length - 5} desa lain`}.</p>
      )}

      <ul className="kc-legenda" aria-label="Arti warna petak">
        <li className="belum">Belum pernah dikunjungi ({jumlah("belum")})</li>
        <li className="lama">Lebih dari 30 hari lalu ({jumlah("lama")})</li>
        <li className="baru">Dalam 30 hari ({jumlah("baru")})</li>
      </ul>
      <PetaWilayah
        desa={desa}
        warna={(kode) => WARNA[perDesa.get(kode)?.keadaan ?? "belum"]}
        info={(kode) => {
          const p = perDesa.get(kode)
          return p ? [`${fmt(p.relawan)} relawan, ${fmt(p.penerima)} penerima beasiswa`, p.terakhir ? `Dikunjungi ${tgl(p.terakhir)}` : "Belum pernah dikunjungi", ...(koor ? [`Koordinator: ${koor[kode] ?? "belum ada"}`] : [])] : []
        }}
      />
      <ul className="kc-papan">
        {petak.map((p) => (
          <li key={p.code} className={`kc-petak ${p.keadaan}`}>
            <h2>{p.name}</h2>
            <p className="kc-angka"><b>{fmt(p.relawan)}</b> relawan</p>
            <span className="kc-batang" aria-hidden="true"><i style={{ width: `${(p.relawan / puncak) * 100}%` }} /></span>
            <p>{p.terakhir ? `Dikunjungi ${tgl(p.terakhir)}` : "Belum pernah dikunjungi"}</p>
            <p className="kc-kecil">{fmt(p.penerima)} penerima beasiswa{koor && <>, koordinator: {koor[p.code] ?? "belum ada"}</>}</p>
          </li>
        ))}
      </ul>
    </div>
  )
}
