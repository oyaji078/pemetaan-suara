import { useEffect, useState } from "react"
import { api } from "./api"
import { JENJANG } from "../shared/penerima.ts"
import "./publik.css"

type Hitung = { kode: string; nama: string; n: number }
type Data = {
  total: number
  perWilayah: Hitung[]
  perJenjang: Hitung[]
  perProgram: Hitung[]
  perTahun: Hitung[]
  pilihan: { kab: { kode: string; nama: string }[]; tahun: string[] }
  nama: { total: number; perHalaman: number; rows: { nama: string; sekolah: string; jenjang: string; program: string; tahun: number | null; kecamatan: string }[] }
}
const nf = (n: number) => n.toLocaleString("id-ID")

function Daftar({ judul, rows }: { judul: string; rows: Hitung[] }) {
  if (!rows.length) return null
  return (
    <section>
      <h2>{judul}</h2>
      <dl>
        {rows.map((r) => (
          <div key={r.kode}>
            <dt>{r.nama}</dt>
            <dd>{nf(r.n)}</dd>
          </div>
        ))}
      </dl>
    </section>
  )
}

/** Siapa saja boleh membuka. Angka untuk semua penerima; nama hanya yang sudah menyetujui (server yang menentukan). */
export default function Publik() {
  const [f, setF] = useState({ kab: "", jenjang: "", tahun: "", q: "", offset: 0 })
  const [d, setD] = useState<Data | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let batal = false
    const t = setTimeout(() => {
      const q = new URLSearchParams(Object.entries(f).filter(([, v]) => v).map(([k, v]) => [k, String(v)]))
      api<Data>("GET", `/api/publik/beasiswa?${q}`).then(({ data }) => {
        if (batal) return
        setError(data.error ?? null)
        if (!data.error) setD(data)
      })
    }, f.q ? 300 : 0)
    return () => ((batal = true), clearTimeout(t))
  }, [f])

  const ubah = (k: "kab" | "jenjang" | "tahun" | "q") => (e: { target: { value: string } }) => setF((x) => ({ ...x, [k]: e.target.value, offset: 0 }))
  const puncak = Math.max(1, ...(d?.perWilayah.map((r) => r.n) ?? []))
  const namaKab = d?.pilihan.kab.find((k) => k.kode === f.kab)?.nama

  return (
    <div className="pb">
      <nav className="pb-bar">
        <a className="pb-brand" href="#/">jejaksuara</a>
        <a href="#/">Peta</a>
        <a href="#/masuk">Masuk</a>
      </nav>
      <header className="pb-hero">
        <h1>
          {d ? <><b>{nf(d.total)}</b> penerima beasiswa di {namaKab ?? "Nusa Tenggara Barat"}</> : "Penerima beasiswa di Nusa Tenggara Barat"}
        </h1>
        <p>Pelajar dan mahasiswa yang sedang atau sudah menerima beasiswa, menurut wilayah, jenjang, program, dan tahun.</p>
      </header>

      <main className="pb-main">
        {error && <p role="alert">{error}</p>}
        {!d && !error && <p className="pb-kosong">Memuat…</p>}
        {d && (
          <>
            <div className="pb-saring">
              <label>
                Kabupaten/kota
                <select value={f.kab} onChange={ubah("kab")}>
                  <option value="">Semua</option>
                  {d.pilihan.kab.map((k) => <option key={k.kode} value={k.kode}>{k.nama}</option>)}
                </select>
              </label>
              <label>
                Jenjang
                <select value={f.jenjang} onChange={ubah("jenjang")}>
                  <option value="">Semua</option>
                  {JENJANG.map((j) => <option key={j}>{j}</option>)}
                </select>
              </label>
              <label>
                Tahun
                <select value={f.tahun} onChange={ubah("tahun")}>
                  <option value="">Semua</option>
                  {d.pilihan.tahun.map((t) => <option key={t}>{t}</option>)}
                </select>
              </label>
            </div>

            <div className="pb-duakolom">
              <section>
                <h2>{f.kab ? "Per kecamatan" : "Per kabupaten/kota"}</h2>
                {d.perWilayah.length === 0 && <p className="pb-kosong">Belum ada penerima untuk pilihan ini.</p>}
                <ul className="pb-batang">
                  {d.perWilayah.map((r) => (
                    <li key={r.kode}>
                      <span>{r.nama}</span>
                      <span aria-hidden="true"><i style={{ width: `${(r.n / puncak) * 100}%` }} /></span>
                      <b>{nf(r.n)}</b>
                    </li>
                  ))}
                </ul>
              </section>
              <div className="pb-rinci">
                <Daftar judul="Jenjang" rows={d.perJenjang} />
                <Daftar judul="Program" rows={d.perProgram} />
                <Daftar judul="Tahun" rows={d.perTahun} />
              </div>
            </div>

            <section className="pb-lembar">
              <header>
                <h2>Daftar nama ({nf(d.nama.total)})</h2>
                <input type="search" value={f.q} onChange={ubah("q")} placeholder="Cari nama" aria-label="Cari nama penerima" />
              </header>
              {d.nama.rows.length === 0 ? (
                <p className="pb-kosong">{f.q ? "Nama itu tidak ada di daftar." : "Belum ada nama yang disetujui untuk ditampilkan."}</p>
              ) : (
                <div className="pb-gulir">
                  <table>
                    <thead>
                      <tr><th scope="col">Nama</th><th scope="col">Sekolah/kampus</th><th scope="col">Jenjang</th><th scope="col">Program</th><th scope="col">Tahun</th><th scope="col">Kecamatan</th></tr>
                    </thead>
                    <tbody>
                      {d.nama.rows.map((r, i) => (
                        <tr key={f.offset + i}>
                          <td><strong>{r.nama}</strong></td><td>{r.sekolah}</td><td>{r.jenjang}</td><td>{r.program}</td><td>{r.tahun}</td><td>{r.kecamatan}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              {d.nama.total > d.nama.perHalaman && (
                <div className="pb-halaman">
                  <button disabled={f.offset === 0} onClick={() => setF((x) => ({ ...x, offset: x.offset - d.nama.perHalaman }))}>Sebelumnya</button>
                  <span>{f.offset + 1}–{Math.min(d.nama.total, f.offset + d.nama.perHalaman)} dari {nf(d.nama.total)}</span>
                  <button disabled={f.offset + d.nama.perHalaman >= d.nama.total} onClick={() => setF((x) => ({ ...x, offset: x.offset + d.nama.perHalaman }))}>Berikutnya</button>
                </div>
              )}
            </section>
            <p className="pb-catatan">
              Nama hanya tampil bila penerimanya, atau orang tua/wali untuk anak, sudah menyetujui. Yang belum menyetujui tetap masuk hitungan.
              NIK, nomor HP, alamat, tanggal lahir, dan foto tidak pernah ditampilkan.
            </p>
          </>
        )}
      </main>
    </div>
  )
}
