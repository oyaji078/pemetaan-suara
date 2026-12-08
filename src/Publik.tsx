import { useEffect, useRef, useState } from "react"
import { api } from "./api"
import { Icon } from "./Icon"
import HubungiAdmin from "./components/HubungiAdmin"
import BilahUtama from "./components/BilahUtama"
import { STATUS_LABEL, type Penerima } from "../shared/penerima.ts"
import pulau from "./ntb-peta.json"
import "./publik.scss"

type Hitung = { kode: string; nama: string; n: number }
type Orang = {
  nama: string; sekolah: string; jenjang: string; program: string; tahun: number | null; kecamatan: string
  // Hanya ada bila yang bersangkutan juga menyetujui foto dan rincian (server yang menentukan).
  foto?: string; kelas?: string; jurusan?: string; status?: Penerima["status"]; mulai?: string; selesai?: string; nominal?: number | null; kabupaten?: string
}
type Data = {
  total: number
  perWilayah: Hitung[]
  perJenjang: Hitung[]
  perProgram: Hitung[]
  perTahun: Hitung[]
  latar: string
  pilihan: { kab: Hitung[]; jenjang: Hitung[]; tahun: Hitung[] }
  nama: { total: number; perHalaman: number; rows: Orang[] }
}
const nf = (n: number) => n.toLocaleString("id-ID")
const tgl = (iso: string) => new Date(iso + "T00:00:00").toLocaleDateString("id-ID", { day: "numeric", month: "long", year: "numeric" })
const inisial = (nama: string) => nama.split(/\s+/).slice(0, 2).map((k) => k[0]?.toUpperCase()).join("")

/** Saringan tersimpan di alamat (`#/beasiswa/<kab>/<jenjang>/<tahun>`), jadi tombol kembali dan tautan ikut bekerja. */
type Saring = { kab: string; jenjang: string; tahun: string }
const alamat = (s: Saring) => (s.kab || s.jenjang || s.tahun ? ["#/beasiswa", s.kab || "semua", s.jenjang || "semua", s.tahun || "semua"].join("/") : "#/beasiswa")
const dariAlamat = (hash: string): Saring => {
  const [, , kab = "", jenjang = "", tahun = ""] = hash.split("/").map((x) => (x === "semua" ? "" : x))
  return { kab, jenjang, tahun }
}

const LANGKAH = [
  { k: "kab", label: "Daerah", semua: "Seluruh NTB" },
  { k: "jenjang", label: "Jenjang", semua: "Semua jenjang" },
  { k: "tahun", label: "Tahun", semua: "Semua tahun" },
] as const

/** Warna tetap per kabupaten/kota: dipakai peta di header dan titik di pilihan Daerah. */
const WARNA: Record<string, string> = {
  ID5201: "#5cc2a0", ID5202: "#f2b84b", ID5203: "#e8815f", ID5204: "#b39ddb", ID5205: "#7fb2e5",
  ID5206: "#e98fae", ID5207: "#5fc9d9", ID5208: "#a8cf5f", ID5271: "#ffe066", ID5272: "#ffe066",
}

// Jawaban terakhir disimpan semenit: bolak-balik saringan, halaman, atau peta tidak meminta ulang. Dibatasi agar memori tidak tumbuh.
const SIMPANAN = new Map<string, { waktu: number; d: Data }>()
const dariSimpanan = (query: string) => {
  const x = SIMPANAN.get(query)
  return x && Date.now() - x.waktu < 60_000 ? x.d : null
}
const simpan = (query: string, d: Data) => {
  SIMPANAN.delete(query)
  SIMPANAN.set(query, { waktu: Date.now(), d })
  if (SIMPANAN.size > 12) SIMPANAN.delete(SIMPANAN.keys().next().value!)
}

/** Wizard hanya untuk menyaring: data di bawahnya sudah tampil sejak awal. */
function Wizard({ s, pilihan }: { s: Saring; pilihan?: Data["pilihan"] }) {
  const [buka, setBuka] = useState<number | null>(null)
  const tombol = useRef<(HTMLButtonElement | null)[]>([])
  const kotak = useRef<HTMLDivElement>(null)
  // Pilihan melayang di atas isi, jadi ditutup begitu perhatian pindah ke luar.
  useEffect(() => {
    if (buka === null) return
    const luar = (e: Event) => !kotak.current?.contains(e.target as Node) && setBuka(null)
    addEventListener("pointerdown", luar)
    addEventListener("focusin", luar)
    return () => (removeEventListener("pointerdown", luar), removeEventListener("focusin", luar))
  }, [buka])
  const tutup = (i: number) => (setBuka(null), tombol.current[i]?.focus())
  const pilih = (i: number, nilai: string) => {
    location.hash = alamat({ ...s, [LANGKAH[i].k]: nilai })
    if (i === LANGKAH.length - 1) return tutup(i)
    setBuka(i + 1) // lanjut ke saringan berikutnya
    tombol.current[i + 1]?.focus()
  }
  const kini = buka === null ? null : LANGKAH[buka]
  return (
    <div ref={kotak} className="pb-wizard" onKeyDown={(e) => e.key === "Escape" && buka !== null && tutup(buka)}>
      <ol className="pb-jalur" aria-label="Saring data, tiga langkah">
        {LANGKAH.map((l, i) => {
          const terpilih = s[l.k] ? (l.k === "kab" ? (pilihan?.kab.find((x) => x.kode === s.kab)?.nama ?? "…") : s[l.k]) : ""
          return (
            <li key={l.k} className={`${buka === i ? "kini" : ""} ${terpilih ? "lewat" : ""}`}>
              <button ref={(el) => void (tombol.current[i] = el)} aria-expanded={buka === i} aria-controls="pb-opsi" onClick={() => setBuka(buka === i ? null : i)}>
                <b aria-hidden="true">{terpilih ? <Icon name="check" size={18} /> : i + 1}</b>
                <span>
                  {l.label}
                  <small>{terpilih || l.semua}</small>
                </span>
                <i aria-hidden="true"><Icon name="chevron" size={16} /></i>
              </button>
            </li>
          )
        })}
      </ol>
      <div id="pb-opsi" className="pb-opsi" role="group" aria-label={kini ? `Pilih ${kini.label.toLowerCase()}` : undefined} hidden={!kini}>
        {kini && pilihan && (
          <>
            <button aria-pressed={!s[kini.k]} onClick={() => pilih(buka!, "")}>{kini.semua}</button>
            {pilihan[kini.k].map((o) => (
              <button key={o.kode} aria-pressed={s[kini.k] === o.kode} disabled={!o.n && s[kini.k] !== o.kode} onClick={() => pilih(buka!, o.kode)}>
                {kini.k === "kab" && <i aria-hidden="true" style={{ background: WARNA[o.kode] }} />}
                {o.nama} <b>{nf(o.n)}</b>
              </button>
            ))}
          </>
        )}
      </div>
    </div>
  )
}

/** Peta penyaring: satu warna per kabupaten/kota; ketuk untuk menyaring. Pengguna keyboard memakai wizard. */
function Peta({ s, pilihan }: { s: Saring; pilihan?: Data["pilihan"] }) {
  const [sorot, setSorot] = useState("")
  const kini = pilihan?.kab.find((x) => x.kode === (sorot || s.kab))
  return (
    <div className="pb-peta" aria-hidden="true">
      <div>
        <svg viewBox={`-4 -4 ${pulau.w + 8} ${pulau.h + 8}`} onMouseLeave={() => setSorot("")}>
          {Object.entries(pulau.kab).map(([kode, d]) => {
            const k = pilihan?.kab.find((x) => x.kode === kode)
            return (
              <path
                key={kode}
                d={d}
                fill={WARNA[kode]}
                className={s.kab === kode ? "pilih" : s.kab ? "redup" : k?.n ? "" : "kosong"}
                onMouseEnter={() => setSorot(kode)}
                onClick={() => k && (location.hash = alamat({ ...s, kab: s.kab === kode ? "" : kode }))}
              >
                {k && <title>{`${k.nama}: ${nf(k.n)} penerima`}</title>}
              </path>
            )
          })}
        </svg>
      </div>
      <p>{kini ? `${kini.nama}: ${nf(kini.n)} penerima` : "Ketuk kabupaten untuk menyaring. Yang pudar belum punya penerima."}</p>
    </div>
  )
}

const Potret = ({ o }: { o: Orang }) => (
  <span className="pb-potret">{o.foto ? <img src={`/api/publik/foto/${o.foto}`} alt={`Foto ${o.nama}`} width={88} height={108} loading="lazy" decoding="async" /> : <span aria-hidden="true">{inisial(o.nama)}</span>}</span>
)

const Baris = ({ isi }: { isi: [string, string | number | null | undefined][] }) => (
  <dl>
    {isi.filter(([, v]) => v).map(([k, v]) => (
      <div key={k}><dt>{k}</dt><dd>{v}</dd></div>
    ))}
  </dl>
)

/** Rincian satu penerima, disusun seperti CV. `<dialog>` bawaan: Esc menutup, fokus terkurung dan kembali ke kartunya. */
function Cv({ o, onTutup }: { o: Orang; onTutup: () => void }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => ref.current?.showModal(), [])
  const periode = o.mulai || o.selesai ? `${o.mulai ? tgl(o.mulai) : "?"} s.d. ${o.selesai ? tgl(o.selesai) : "?"}` : ""
  return (
    <dialog ref={ref} className="cv" aria-labelledby="cv-nama" onClose={onTutup} onClick={(e) => e.target === ref.current && ref.current.close()}>
      <button className="cv-tutup" autoFocus aria-label="Tutup rincian" onClick={() => ref.current?.close()}>
        <Icon name="x" size={20} />
      </button>
      <div className="cv-isi">
        <div className="cv-samping">
          <Potret o={o} />
          <h2 id="cv-nama">{o.nama}</h2>
          <p>{[o.jenjang, o.kelas].filter(Boolean).join(" ")}</p>
          {o.status && <span className={`cv-status ${o.status}`}>{STATUS_LABEL[o.status]}</span>}
        </div>
        <div className="cv-utama">
          <section>
            <h3><Icon name="graduation" size={18} /> Pendidikan</h3>
            <p className="cv-besar">{o.sekolah || "Sekolah belum diisi"}</p>
            <Baris isi={[["Jenjang", o.jenjang], ["Kelas", o.kelas], ["Jurusan", o.jurusan]]} />
          </section>
          <section>
            <h3><Icon name="sparkles" size={18} /> Beasiswa</h3>
            <p className="cv-besar">{o.program || "Program belum diisi"}</p>
            <Baris isi={[["Tahun", o.tahun], ["Periode", periode], ["Nominal per periode", o.nominal != null ? `Rp ${nf(o.nominal)}` : ""], ["Status", o.status && STATUS_LABEL[o.status]]]} />
          </section>
          <section>
            <h3><Icon name="pin" size={18} /> Wilayah</h3>
            <Baris isi={[["Kecamatan", o.kecamatan], ["Kabupaten/kota", o.kabupaten]]} />
          </section>
        </div>
      </div>
    </dialog>
  )
}

function Angka({ judul, rows }: { judul: string; rows: Hitung[] }) {
  if (!rows.length) return null
  const puncak = Math.max(...rows.map((r) => r.n))
  return (
    <section>
      <h3>{judul}</h3>
      <ul className="pb-batang">
        {rows.map((r) => (
          <li key={r.kode}>
            <span>{r.nama}</span>
            <span aria-hidden="true"><i style={{ width: `${(r.n / puncak) * 100}%` }} /></span>
            <b>{nf(r.n)}</b>
          </li>
        ))}
      </ul>
    </section>
  )
}

/** Siapa saja boleh membuka. Angka untuk semua penerima; nama, foto, dan rincian hanya yang sudah menyetujui (server yang menentukan). */
export default function Publik({ hash }: { hash: string }) {
  const s = dariAlamat(hash)
  const kunci = alamat(s)
  const [cari, setCari] = useState("")
  const [hal, setHal] = useState({ kunci: "", offset: 0 })
  const offset = hal.kunci === kunci + cari ? hal.offset : 0 // ganti saringan atau pencarian: kembali ke halaman pertama
  const query = new URLSearchParams(Object.entries({ ...s, q: cari, offset: offset || "" }).filter(([, v]) => v).map(([k, v]) => [k, String(v)])).toString()
  const [hasil, setHasil] = useState<{ query: string; d: Data } | null>(() => {
    const d = dariSimpanan(query)
    return d && { query, d }
  })
  const [lengkap, setLengkap] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [pilih, setPilih] = useState<Orang | null>(null)
  const atas = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const ada = dariSimpanan(query)
    if (ada) return (setError(null), setHasil({ query, d: ada }))
    let batal = false
    const t = setTimeout(() => {
      api<Data>("GET", `/api/publik/beasiswa?${query}`).then(({ data }) => {
        if (batal) return
        setError(data.error ?? null)
        if (!data.error) (simpan(query, data), setHasil({ query, d: data }))
      })
    }, cari ? 300 : 0)
    return () => ((batal = true), clearTimeout(t))
  }, [query])

  const d = hasil?.d // data lama tetap tampil (diredupkan) selagi yang baru dimuat
  const memuat = !error && hasil?.query !== query
  const disaring = !!(s.kab || s.jenjang || s.tahun || cari)
  const geser = (arah: number) => {
    setHal({ kunci: kunci + cari, offset: offset + arah * d!.nama.perHalaman })
    atas.current?.scrollIntoView({ behavior: "smooth", block: "start" })
  }
  const reset = () => (setCari(""), (location.hash = "#/beasiswa"))

  return (
    <div className="pb">
      <div className="pb-bilah"><BilahUtama aktif="beasiswa" /></div>
      <main className="pb-main">
        <header className={`pb-hero${d?.latar ? " bergambar" : ""}`} style={d?.latar ? { backgroundImage: `linear-gradient(105deg, rgba(8,44,30,.94) 20%, rgba(8,44,30,.55)), url("/api/publik/latar?v=${encodeURIComponent(d.latar)}")` } : undefined}>
          <div className="pb-hero-teks">
            <h1>Penerima beasiswa Nusa Tenggara Barat</h1>
            <p>Ketuk kartu untuk membuka profil penerima.</p>
            <dl>
              <div><dt>penerima</dt><dd>{d ? nf(d.total) : "…"}</dd></div>
              <div><dt>{s.kab ? "kecamatan" : "kab./kota"}</dt><dd>{d ? nf(d.perWilayah.length) : "…"}</dd></div>
              <div><dt>program</dt><dd>{d ? nf(d.perProgram.length) : "…"}</dd></div>
            </dl>
          </div>
          <Peta s={s} pilihan={d?.pilihan} />
        </header>

        <div className="pb-saring" ref={atas}>
          <Wizard s={s} pilihan={d?.pilihan} />
          <div className="pb-cari">
            <label>
              <Icon name="search" size={18} />
              <input type="search" value={cari} onChange={(e) => setCari(e.target.value)} placeholder="Cari nama penerima" aria-label="Cari nama penerima" />
            </label>
            <button onClick={reset} disabled={!disaring}>Atur ulang</button>
          </div>
        </div>

        {error && <p role="alert" className="pb-kosong">{error}</p>}
        <p className="sr-only" aria-live="polite">{d && !memuat ? `${nf(d.nama.total)} penerima ditampilkan` : ""}</p>

        {!error && (
          <ul className={`pb-kartu${memuat ? " redup" : ""}`} aria-busy={memuat}>
            {!d && Array.from({ length: 12 }, (_, i) => <li key={i} className="pb-rangka" aria-hidden="true" />)}
            {d?.nama.rows.map((o, i) => (
              <li key={`${offset + i}-${o.nama}`}>
                <button onClick={() => setPilih(o)} aria-haspopup="dialog">
                  <span className="pb-pita" aria-hidden="true" />
                  <Potret o={o} />
                  <strong>{o.nama}</strong>
                  <span>{o.sekolah}</span>
                  <span className="pb-cap">{o.jenjang && <i>{o.jenjang}</i>}{o.tahun && <i>{o.tahun}</i>}</span>
                  <small>Lihat profil</small>
                </button>
              </li>
            ))}
          </ul>
        )}
        {d && !memuat && !error && d.nama.rows.length === 0 && (
          <div className="pb-kosong">
            <p>{cari ? "Nama itu tidak ada di daftar." : "Belum ada penerima di pilihan ini."}</p>
            {disaring && <button onClick={reset}>Tampilkan semua</button>}
          </div>
        )}
        {d && d.nama.total > d.nama.perHalaman && (
          <nav className="pb-halaman" aria-label="Halaman kartu">
            <button disabled={offset === 0 || memuat} onClick={() => geser(-1)}>Sebelumnya</button>
            <span>{offset + 1}–{Math.min(d.nama.total, offset + d.nama.perHalaman)} dari {nf(d.nama.total)}</span>
            <button disabled={offset + d.nama.perHalaman >= d.nama.total || memuat} onClick={() => geser(1)}>Berikutnya</button>
          </nav>
        )}

        {d && d.total > 0 && (
          <details className="pb-lengkap" onToggle={(e) => setLengkap(e.currentTarget.open)}>
            <summary>Angka lengkap per wilayah, jenjang, program, dan tahun</summary>
            {lengkap && (
              <div className="pb-angka">
                <Angka judul={s.kab ? "Per kecamatan" : "Per kabupaten/kota"} rows={d.perWilayah} />
                <Angka judul="Jenjang" rows={d.perJenjang} />
                <Angka judul="Program" rows={d.perProgram} />
                <Angka judul="Tahun" rows={d.perTahun} />
              </div>
            )}
          </details>
        )}
      </main>
      <HubungiAdmin />
      {pilih && <Cv o={pilih} onTutup={() => setPilih(null)} />}
    </div>
  )
}
