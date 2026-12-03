import { useEffect, useState } from "react"
import { api } from "../api"
import { Icon } from "../Icon"
import type { Desa } from "../data"
import { ALL_IZIN, IZIN_LABEL, ROLE_LABEL, grantable, rolesCreatableBy, type Izin, type Role, type User } from "../store"
import Kredensial, { type Kred } from "./Kredensial"
import ScopePicker, { type Terisi } from "./ScopePicker"
import { wilayahName } from "./shared"

const TINGKAT: Record<Role, { judul: string; isi: string }> = {
  admin: { judul: "Admin kabupaten/kota", isi: "Mengelola seluruh kabupaten/kota, termasuk akun koordinator di bawahnya." },
  koor_kec: { judul: "Koordinator kecamatan", isi: "Mengelola satu atau beberapa kecamatan dan akun koordinator desa." },
  koor_desa: { judul: "Koordinator desa", isi: "Mengisi data di desa/kelurahan yang ditugaskan." },
  pengamat: { judul: "Pengamat", isi: "Hanya melihat; NIK dan nomor HP tersamar, tanpa tombol ubah." },
  pimpinan: { judul: "Pimpinan", isi: "Hanya membaca dan mencetak laporan; tidak melihat data perorangan." },
  superadmin: { judul: "Superadmin", isi: "" },
}
const LANGKAH = ["Tingkat", "Wilayah", "Data akun", "Ringkasan"]

type Hasil = { rows: Kred[]; dilewati?: number }

/** Wizard pembuatan akun: tingkat → wilayah (kabupaten → kecamatan → desa) → data → ringkasan → kredensial. Sandi awal otomatis. */
export default function AkunWizard({ actor, desa, onDone }: { actor: User; desa: Desa[]; onDone: () => void }) {
  const roles = rolesCreatableBy(actor)
  const [langkah, setLangkah] = useState(0)
  const [role, setRole] = useState<Role | null>(null)
  const [scope, setScope] = useState<string[]>([])
  const [konteks, setKonteks] = useState("") // kecamatan (akun desa) atau kabupaten (akun kecamatan) yang sedang dibuka
  const [terisi, setTerisi] = useState<Terisi>({ kec: {}, desa: {} })
  const [satuAkun, setSatuAkun] = useState(false)
  const [nama, setNama] = useState("")
  const [hp, setHp] = useState("")
  const [username, setUsername] = useState("")
  const [berlaku, setBerlaku] = useState("")
  const [tambah, setTambah] = useState<Izin[]>([])
  const [cabut, setCabut] = useState<Izin[]>([])
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [hasil, setHasil] = useState<Hasil | null>(null)

  useEffect(() => {
    api<Terisi>("GET", "/api/akun/terisi").then(({ data }) => data.kec && setTerisi(data as Terisi))
  }, [])

  const perWilayah = (role === "koor_kec" || role === "koor_desa") && !satuAkun
  const butuhNama = !perWilayah
  const diberi = grantable(actor)
  const toggleIzin = (list: Izin[], set: (v: Izin[]) => void, i: Izin) => set(list.includes(i) ? list.filter((x) => x !== i) : [...list, i])
  const namaDari = (kode: string) => `${role === "koor_kec" ? "Koordinator Kec. " : "Koordinator "}${wilayahName(kode, desa)}`

  const bisaLanjut = langkah === 0 ? !!role : langkah === 1 ? scope.length > 0 : langkah === 2 ? !butuhNama || nama.trim().length > 0 : true

  async function buat() {
    if (!role) return
    setBusy(true)
    setError(null)
    const rows: Kred[] = []
    // Satu akun per wilayah terpilih (bawaan untuk koordinator), atau satu akun untuk semua wilayah.
    const daftar = perWilayah ? scope.map((s) => [s]) : [scope]
    for (const sc of daftar) {
      const { data } = await api<{ akun: User; sandi: string }>("POST", "/api/akun", {
        role, scope: sc, nama: perWilayah ? namaDari(sc[0]) : nama.trim(), etiket: perWilayah ? wilayahName(sc[0], desa) : undefined,
        hp: perWilayah ? "" : hp, username: perWilayah ? "" : username, expires_at: berlaku, izin_tambah: tambah, izin_cabut: cabut,
      })
      if (data.error || !data.akun) {
        setError(`${rows.length ? `${rows.length} akun sudah dibuat (lihat di bawah), lalu berhenti: ` : ""}${data.error ?? "Gagal membuat akun."}`)
        break
      }
      rows.push({ nama: data.akun.nama, username: data.akun.username, sandi: data.sandi, wilayah: sc.map((c) => wilayahName(c, desa)).join(", ") })
    }
    setBusy(false)
    if (rows.length) setHasil({ rows })
  }

  async function massal() {
    if (!role || !konteks) return
    const tingkat = role === "koor_desa" ? "desa" : "kec"
    const bagian = tingkat === "desa" ? "desa yang belum punya koordinator di kecamatan ini" : "kecamatan yang belum punya koordinator di kabupaten ini"
    if (!window.confirm(`Buat akun untuk semua ${bagian}? Kata sandi sementara tampil sekali di layar berikutnya.`)) return
    setBusy(true)
    setError(null)
    const { data } = await api<{ dibuat: { nama: string; username: string; sandi: string; wilayah: string }[]; dilewati: number }>("POST", "/api/akun/massal", { tingkat, kode: konteks })
    setBusy(false)
    if (data.error) return setError(data.error)
    if (!data.dibuat.length) return setError("Semua wilayah di sini sudah punya akun koordinator.")
    setHasil({ rows: data.dibuat, dilewati: data.dilewati })
  }

  if (hasil)
    return (
      <>
        <Kredensial rows={hasil.rows} judul={hasil.rows.length === 1 ? "Akun berhasil dibuat" : `${hasil.rows.length} akun berhasil dibuat`} catatan={hasil.dilewati ? `${hasil.dilewati} wilayah dilewati karena sudah punya akun.` : undefined} />
        {error && <p className="ad-error" role="alert">{error}</p>}
        <div className="ad-actions">
          <button className="ad-primary" type="button" onClick={onDone}>Selesai, kembali ke daftar</button>
        </div>
      </>
    )

  return (
    <div className="ad-card glass ad-form ad-wizard">
      <button type="button" className="ad-back" onClick={onDone}>
        <Icon name="chevron" size={16} /> Kembali
      </button>
      <h1 className="ad-title">Buat akun</h1>
      <ol className="ad-steps" aria-label="Langkah">
        {LANGKAH.map((l, i) => (
          <li key={l} className={i === langkah ? "on" : i < langkah ? "done" : ""} aria-current={i === langkah ? "step" : undefined}>
            <span>{i + 1}</span> {l}
          </li>
        ))}
      </ol>

      {langkah === 0 && (
        <div className="ad-choice" role="radiogroup" aria-label="Tingkat akun">
          {roles.map((r) => (
            <button type="button" key={r} role="radio" aria-checked={role === r} className={role === r ? "on" : ""} onClick={() => (setRole(r), setScope([]), setKonteks(""))}>
              <strong>{TINGKAT[r].judul}</strong>
              <small>{TINGKAT[r].isi}</small>
            </button>
          ))}
        </div>
      )}

      {langkah === 1 && role && (
        <>
          <p className="ad-muted">
            {role === "admin" ? "Pilih kabupaten/kota." : role === "koor_kec" ? "Pilih kabupaten/kota, lalu centang kecamatan." : role === "koor_desa" ? "Pilih kabupaten/kota, kecamatan, lalu centang desa/kelurahan." : "Pilih wilayah yang boleh dilihat."}
          </p>
          <ScopePicker role={role} value={scope} onChange={setScope} desa={desa} actor={actor} terisi={terisi} onContext={setKonteks} />
          {(role === "koor_desa" || role === "koor_kec") && konteks && (
            <button type="button" className="ad-secondary" onClick={massal} disabled={busy}>
              <Icon name="users" size={16} /> {role === "koor_desa" ? "Buat akun untuk semua desa di kecamatan ini yang belum punya" : "Buat akun untuk semua kecamatan di kabupaten ini yang belum punya"}
            </button>
          )}
        </>
      )}

      {langkah === 2 && role && (
        <>
          {(role === "koor_kec" || role === "koor_desa") && scope.length > 1 && (
            <fieldset className="ad-chips">
              <legend>Cara membuat</legend>
              <button type="button" className={!satuAkun ? "on" : ""} onClick={() => setSatuAkun(false)}>Satu akun per wilayah ({scope.length} akun)</button>
              <button type="button" className={satuAkun ? "on" : ""} onClick={() => setSatuAkun(true)}>Satu akun untuk semuanya</button>
            </fieldset>
          )}
          {perWilayah ? (
            <p className="ad-info">
              Nama dan nama pengguna dibuat otomatis (mis. <b>{role === "koor_kec" ? "kec." : "desa."}{wilayahName(scope[0], desa).toLowerCase().replace(/[^a-z0-9]+/g, "-")}</b>). Bisa diubah nanti lewat menu Ubah.
            </p>
          ) : (
            <>
              <label>
                Nama lengkap
                <input value={nama} onChange={(e) => setNama(e.target.value)} autoComplete="off" />
              </label>
              <label>
                Nomor HP (opsional)
                <input value={hp} onChange={(e) => setHp(e.target.value)} inputMode="tel" autoComplete="off" />
              </label>
              <label>
                Nama pengguna (kosongkan agar dibuat otomatis)
                <input value={username} onChange={(e) => setUsername(e.target.value)} autoCapitalize="none" autoCorrect="off" spellCheck={false} />
              </label>
            </>
          )}
          <label>
            Masa berlaku akun (opsional)
            <input type="date" value={berlaku} onChange={(e) => setBerlaku(e.target.value)} />
            <small className="ad-muted">Untuk relawan sementara. Setelah tanggal ini akun tidak bisa masuk.</small>
          </label>
          <details className="ad-more">
            <summary>Hak tambahan (tingkat lanjut)</summary>
            <p className="ad-muted">Bawaan peran sudah cukup untuk hampir semua kasus. Anda hanya bisa memberi atau mencabut hak yang Anda miliki sendiri.</p>
            {ALL_IZIN.filter((i) => diberi.includes(i)).map((i) => (
              <div key={i} className="ad-izin">
                <span>{IZIN_LABEL[i]}</span>
                <span className="ad-chips">
                  <button type="button" className={tambah.includes(i) ? "on" : ""} onClick={() => (setCabut(cabut.filter((x) => x !== i)), toggleIzin(tambah, setTambah, i))}>Tambah</button>
                  <button type="button" className={cabut.includes(i) ? "on" : ""} onClick={() => (setTambah(tambah.filter((x) => x !== i)), toggleIzin(cabut, setCabut, i))}>Cabut</button>
                </span>
              </div>
            ))}
          </details>
        </>
      )}

      {langkah === 3 && role && (
        <dl className="ad-kred-single">
          <div><dt>Tingkat</dt><dd>{ROLE_LABEL[role]}</dd></div>
          <div><dt>Jumlah akun</dt><dd>{perWilayah ? scope.length : 1}</dd></div>
          <div><dt>Wilayah</dt><dd>{scope.map((c) => wilayahName(c, desa)).join(", ")}</dd></div>
          {!perWilayah && <div><dt>Nama</dt><dd>{nama}</dd></div>}
          <div><dt>Masa berlaku</dt><dd>{berlaku || "Tanpa batas"}</dd></div>
          <div><dt>Hak tambahan</dt><dd>{tambah.length + cabut.length ? [...tambah.map((i) => `+ ${IZIN_LABEL[i]}`), ...cabut.map((i) => `− ${IZIN_LABEL[i]}`)].join("; ") : "Sesuai bawaan peran"}</dd></div>
        </dl>
      )}

      {error && <p className="ad-error" role="alert">{error}</p>}
      <div className="ad-actions">
        {langkah > 0 && <button type="button" className="ad-secondary" onClick={() => (setError(null), setLangkah(langkah - 1))} disabled={busy}>Kembali</button>}
        {langkah < 3 ? (
          <button type="button" className="ad-primary" onClick={() => (setError(null), setLangkah(langkah + 1))} disabled={!bisaLanjut}>Lanjut</button>
        ) : (
          <button type="button" className="ad-primary" onClick={buat} disabled={busy}>{busy ? "Membuat…" : perWilayah && scope.length > 1 ? `Buat ${scope.length} akun` : "Buat akun"}</button>
        )}
      </div>
    </div>
  )
}
