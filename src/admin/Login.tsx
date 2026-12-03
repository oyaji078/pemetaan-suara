import { useState, type FormEvent } from "react"
import { login } from "../store"
import { Icon } from "../Icon"
import { goto } from "./shared"

export default function Login() {
  const [username, setUsername] = useState("")
  const [password, setPassword] = useState("")
  const [show, setShow] = useState(false)
  const [error, setError] = useState<{ pesan: string; kode?: string } | null>(null)
  const [busy, setBusy] = useState(false)
  const [lupa, setLupa] = useState(false)
  const [kode, setKode] = useState("")
  const [perluKode, setPerluKode] = useState(false)

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setBusy(true)
    setError(null)
    const r = await login(username, password, kode)
    setBusy(false)
    if (r.kode === "butuh-otp") return setPerluKode(true)
    if (r.error) return setError({ pesan: r.error, kode: r.kode })
    goto("#/panel") // bila sandi masih sementara, panel langsung meminta ganti sandi
  }

  return (
    <main className="ad-login">
      <section className="ad-login-story" aria-hidden="true">
        <span className="ad-login-logo"><Icon name="paw" size={34} /></span>
        <p>DATA WILAYAH NTB</p>
        <h2>Setiap langkah meninggalkan jejak.</h2>
        <span>Kelola penerima beasiswa, relawan, dan kunjungan dalam satu peta yang rapi.</span>
      </section>
      <form className="ad-card glass" onSubmit={submit}>
        <a className="ad-back" href="#/">
          <Icon name="chevron" size={16} /> Kembali ke peta
        </a>
        <div className="ad-login-title"><span className="ad-brand-mark"><Icon name="paw" size={22} /></span><div><small>JEJAK SUARA</small><h1>Selamat datang</h1></div></div>
        <p className="ad-muted">Untuk superadmin, admin, koordinator, pengamat, dan pimpinan.</p>

        <label>
          Nama pengguna
          <input value={username} onChange={(e) => setUsername(e.target.value)} autoComplete="username" autoCapitalize="none" autoCorrect="off" spellCheck={false} required />
        </label>
        <label>
          Kata sandi
          <span className="ad-pass">
            <input type={show ? "text" : "password"} value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" required />
            <button type="button" className="ad-passtoggle" onClick={() => setShow(!show)} aria-pressed={show} aria-label={show ? "Sembunyikan kata sandi" : "Tampilkan kata sandi"}>
              {show ? "Sembunyikan" : "Tampilkan"}
            </button>
          </span>
        </label>
        {perluKode && (
          <label>
            Kode 6 angka dari aplikasi autentikator
            <input value={kode} onChange={(e) => setKode(e.target.value)} inputMode="numeric" autoComplete="one-time-code" maxLength={7} autoFocus required />
          </label>
        )}
        {error && (
          <p className={error.kode === "terkunci" ? "ad-warn" : "ad-error"} role="alert">
            {error.pesan}
          </p>
        )}
        <button className="ad-primary" type="submit" disabled={busy}>
          {busy ? "Memeriksa…" : "Masuk"}
        </button>

        <button type="button" className="ad-linkbtn ad-forgot" onClick={() => setLupa(!lupa)} aria-expanded={lupa}>
          Lupa kata sandi?
        </button>
        {lupa && (
          <p className="ad-muted">
            Kata sandi tidak bisa dilihat ataupun dikirim lewat email. Hubungi atasan Anda (koordinator kecamatan, admin kabupaten, atau superadmin): mereka bisa membuatkan kata sandi sementara baru, yang wajib Anda ganti saat masuk.
          </p>
        )}
      </form>
    </main>
  )
}
