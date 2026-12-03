// Verifikasi dua langkah (opsional per akun). shortcut: tanpa kode QR (butuh pustaka); kunci diketik atau dibuka lewat tautan di ponsel.
import { useEffect, useState, type FormEvent } from "react"
import { api } from "../api"

export default function DuaFaktor() {
  const [aktif, setAktif] = useState<boolean | null>(null)
  const [daftar, setDaftar] = useState<{ rahasia: string; uri: string } | null>(null)
  const [sandi, setSandi] = useState("")
  const [kode, setKode] = useState("")
  const [msg, setMsg] = useState<{ ok: boolean; teks: string } | null>(null)
  useEffect(() => void api<{ aktif: boolean }>("GET", "/api/2fa").then(({ data }) => setAktif(!!data.aktif)), [])

  const kirim = async (e: FormEvent) => {
    e.preventDefault()
    const aksi = aktif ? "matikan" : daftar ? "aktifkan" : "mulai"
    const { data } = await api<{ rahasia?: string; uri?: string }>("POST", `/api/2fa/${aksi}`, { sandi, kode })
    if (data.error) return setMsg({ ok: false, teks: data.error })
    setKode("")
    if (aksi === "mulai") return setDaftar({ rahasia: data.rahasia!, uri: data.uri! }), setMsg(null)
    setSandi("")
    setDaftar(null)
    setAktif(aksi === "aktifkan")
    setMsg({ ok: true, teks: aksi === "aktifkan" ? "Aktif. Perangkat lain dikeluarkan; berikutnya masuk memakai sandi dan kode." : "Verifikasi dua langkah dimatikan." })
  }

  if (aktif === null) return null
  return (
    <section className="ad-card glass">
      <h2 className="ad-title">Verifikasi dua langkah</h2>
      <p className="ad-muted">
        {aktif ? "Aktif: masuk butuh kata sandi dan kode dari aplikasi autentikator." : "Tambahan pengaman: selain kata sandi, masuk butuh kode 6 angka dari ponsel Anda (Google Authenticator, Microsoft Authenticator, atau sejenisnya)."}
      </p>
      <form className="ad-form" onSubmit={kirim}>
        {daftar && (
          <>
            <p>1. Di aplikasi autentikator, tambah akun dengan "masukkan kunci", lalu ketik kunci ini (jenis: berbasis waktu):</p>
            <p className="mono"><strong>{daftar.rahasia.match(/.{4}/g)!.join(" ")}</strong></p>
            <p><a href={daftar.uri}>Atau buka langsung di aplikasi autentikator (bila halaman ini dibuka di ponsel)</a></p>
            <p>2. Ketik 6 angka yang muncul.</p>
          </>
        )}
        {!daftar && (
          <label>
            Kata sandi Anda
            <input type="password" autoComplete="current-password" value={sandi} onChange={(e) => setSandi(e.target.value)} required />
          </label>
        )}
        {(daftar || aktif) && (
          <label>
            Kode 6 angka
            <input inputMode="numeric" autoComplete="one-time-code" maxLength={7} value={kode} onChange={(e) => setKode(e.target.value)} required />
          </label>
        )}
        <div className="ad-actions">
          <button className={aktif ? "ad-secondary" : "ad-primary"} type="submit">{aktif ? "Matikan" : daftar ? "Aktifkan" : "Siapkan"}</button>
          {daftar && <button type="button" className="ad-secondary" onClick={() => (setDaftar(null), setMsg(null))}>Batal</button>}
        </div>
      </form>
      {msg && <p className={msg.ok ? "ad-info" : "ad-error"} role="status">{msg.teks}</p>}
      <p className="ad-muted">Ponsel hilang? Minta atasan melakukan Reset sandi; itu juga mematikan verifikasi dua langkah.</p>
    </section>
  )
}
