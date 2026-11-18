import { useState, type FormEvent } from "react"
import { login } from "../store"
import { Icon } from "../Icon"
import { goto } from "./shared"

const DEMO = [
  { label: "Superadmin", username: "superadmin", password: "super123" },
  { label: "Admin", username: "admin", password: "admin123" },
  { label: "Koordinator", username: "koordinator", password: "koor123" },
]

export default function Login() {
  const [username, setUsername] = useState("")
  const [password, setPassword] = useState("")
  const [error, setError] = useState<string | null>(null)

  const submit = (e: FormEvent) => {
    e.preventDefault()
    const message = login(username, password)
    setError(message)
    if (!message) goto("#/panel")
  }

  return (
    <main className="ad-login">
      <form className="ad-card glass" onSubmit={submit}>
        <a className="ad-back" href="#/">
          <Icon name="chevron" size={16} /> Kembali ke peta
        </a>
        <h1>Masuk</h1>
        <p className="ad-muted">Untuk superadmin, admin, dan koordinator wilayah.</p>

        <label>
          Nama pengguna
          <input value={username} onChange={(e) => setUsername(e.target.value)} autoComplete="username" autoCapitalize="none" required />
        </label>
        <label>
          Kata sandi
          <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" required />
        </label>
        {error && <p className="ad-error" role="alert">{error}</p>}
        <button className="ad-primary" type="submit">
          Masuk
        </button>

        <div className="ad-demo">
          <strong>Akun contoh (prototipe)</strong>
          <p className="ad-muted">Ketuk salah satu untuk mengisi otomatis, lalu tekan Masuk.</p>
          <div>
            {DEMO.map((d) => (
              <button
                type="button"
                key={d.username}
                onClick={() => {
                  setUsername(d.username)
                  setPassword(d.password)
                  setError(null)
                }}
              >
                {d.label}
              </button>
            ))}
          </div>
          <p className="ad-warn">
            Prototipe: data dan kata sandi hanya disimpan di browser ini dan belum aman untuk data nyata.
          </p>
        </div>
      </form>
    </main>
  )
}
