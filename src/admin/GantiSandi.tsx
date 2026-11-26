import { useState, type FormEvent } from "react"
import { api } from "../api"
import { refresh } from "../store"
import { checkPassword, strength } from "../../shared/username.ts"

const LABEL = ["Terlalu lemah", "Lemah", "Cukup", "Kuat", "Sangat kuat"]

/** Ganti kata sandi sendiri. `forced`: sandi sementara dari atasan, wajib diganti sebelum bisa memakai aplikasi. */
export default function GantiSandi({ username, forced = false, onDone }: { username: string; forced?: boolean; onDone?: () => void }) {
  const [lama, setLama] = useState("")
  const [baru, setBaru] = useState("")
  const [ulang, setUlang] = useState("")
  const [show, setShow] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [ok, setOk] = useState(false)
  const [busy, setBusy] = useState(false)

  const aturan = baru ? checkPassword(baru, username) : null
  const skor = baru ? strength(baru) : 0
  const type = show ? "text" : "password"

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setError(null)
    if (aturan) return setError(aturan)
    if (baru !== ulang) return setError("Pengulangan kata sandi baru tidak sama.")
    setBusy(true)
    const { data } = await api("POST", "/api/sandi", { lama, baru })
    setBusy(false)
    if (data.error) return setError(data.error)
    setOk(true)
    setLama("")
    setBaru("")
    setUlang("")
    await refresh() // must_change berubah → panel terbuka
    onDone?.()
  }

  return (
    <form className="ad-form ad-gantisandi" onSubmit={submit} noValidate>
      <label>
        {forced ? "Kata sandi sementara (dari atasan)" : "Kata sandi saat ini"}
        <input type={type} value={lama} onChange={(e) => setLama(e.target.value)} autoComplete="current-password" />
      </label>
      <label>
        Kata sandi baru
        <input type={type} value={baru} onChange={(e) => setBaru(e.target.value)} autoComplete="new-password" aria-describedby="kekuatan" />
      </label>
      <div id="kekuatan" className="ad-strength" aria-live="polite">
        <span className="ad-strength-bar" data-skor={skor}>
          {[1, 2, 3, 4].map((i) => (
            <i key={i} className={skor >= i ? "on" : ""} />
          ))}
        </span>
        <small className={aturan ? "ad-field-error" : "ad-muted"}>{baru ? aturan ?? LABEL[skor] : "Minimal 8 karakter, memuat huruf dan angka."}</small>
      </div>
      <label>
        Ulangi kata sandi baru
        <input type={type} value={ulang} onChange={(e) => setUlang(e.target.value)} autoComplete="new-password" />
      </label>
      <label className="ad-consent">
        <input type="checkbox" checked={show} onChange={(e) => setShow(e.target.checked)} /> Tampilkan kata sandi
      </label>
      {error && <p className="ad-error" role="alert">{error}</p>}
      {ok && !forced && <p className="ad-info" role="status">Kata sandi diganti. Perangkat lain otomatis keluar.</p>}
      <button className="ad-primary" type="submit" disabled={busy || !lama || !baru || !ulang}>
        {busy ? "Menyimpan…" : "Simpan kata sandi"}
      </button>
    </form>
  )
}
