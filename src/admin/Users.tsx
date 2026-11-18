import { useMemo, useState, type FormEvent } from "react"
import { Icon } from "../Icon"
import type { Desa } from "../data"
import { ROLE_LABEL, canManage, rolesCreatableBy, saveUser, setActive, useStore, type Role, type User } from "../store"
import { unique, useMyDesa } from "./shared"

export default function Users({ user }: { user: User }) {
  const { users } = useStore()
  const desa = useMyDesa(user)
  const [editing, setEditing] = useState<User | "new" | null>(null)
  const [message, setMessage] = useState<string | null>(null)

  if (desa === undefined) return <p className="ad-muted">Memuat…</p>
  if (desa === null) return <p className="ad-error">Daftar desa gagal dimuat. Muat ulang halaman.</p>

  const isSuper = user.role === "superadmin"
  const noun = isSuper ? "pengguna" : "koordinator"
  const names = new Map(desa.map((d) => [d.code, d.name]))
  const kabNames = new Map(unique(desa, "kab").map((k) => [k.code, k.label]))
  const managed = users.filter((u) => canManage(user, u))

  if (editing)
    return <UserForm actor={user} desa={desa} editing={editing === "new" ? null : editing} onDone={() => setEditing(null)} />

  const scopeText = (u: User) =>
    u.role === "admin"
      ? u.scope.map((c) => kabNames.get(c) ?? c).join(", ")
      : `${u.scope.length} desa/kelurahan: ${u.scope.slice(0, 2).map((c) => names.get(c) ?? c).join(", ")}${u.scope.length > 2 ? ", …" : ""}`

  return (
    <>
      <div className="ad-head">
        <h1 className="ad-title">{isSuper ? "Pengguna" : "Koordinator"}</h1>
        <button className="ad-primary" onClick={() => (setMessage(null), setEditing("new"))}>
          <Icon name="plus" size={18} /> Tambah {noun}
        </button>
      </div>
      {message && <p className="ad-error" role="alert">{message}</p>}

      {managed.length === 0 ? (
        <p className="ad-empty">Belum ada {noun}. Tekan "Tambah {noun}" untuk membuat yang pertama.</p>
      ) : (
        <ul className="ad-list">
          {managed.map((u) => (
            <li key={u.id} className={`ad-user ${u.aktif ? "" : "off"}`}>
              <div>
                <strong>{u.nama}</strong>{" "}
                <span className={`ad-role ad-role-${u.role}`}>{ROLE_LABEL[u.role]}</span>
                {!u.aktif && <span className="ad-chip todo">Nonaktif</span>}
                <small>
                  @{u.username} · {scopeText(u)}
                </small>
              </div>
              <div className="ad-actions">
                <button className="ad-secondary" onClick={() => (setMessage(null), setEditing(u))}>
                  <Icon name="edit" size={16} /> Ubah
                </button>
                <button
                  className="ad-secondary"
                  onClick={() => {
                    if (u.aktif && !window.confirm(`Nonaktifkan ${u.nama}? Akun ini tidak bisa masuk sampai diaktifkan lagi.`)) return
                    setMessage(setActive(user, u.id, !u.aktif))
                  }}
                >
                  {u.aktif ? "Nonaktifkan" : "Aktifkan"}
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </>
  )
}

type FormProps = { actor: User; desa: Desa[]; editing: User | null; onDone: () => void }

function UserForm({ actor, desa, editing, onDone }: FormProps) {
  const roles = rolesCreatableBy(actor)
  const [role, setRole] = useState<Role>(editing?.role ?? roles[roles.length - 1])
  const [nama, setNama] = useState(editing?.nama ?? "")
  const [username, setUsername] = useState(editing?.username ?? "")
  const [password, setPassword] = useState("")
  const [scope, setScope] = useState<string[]>(editing?.scope ?? [])
  const [error, setError] = useState<string | null>(null)

  const submit = (e: FormEvent) => {
    e.preventDefault()
    const message = saveUser(actor, { id: editing?.id, nama, username, password, role, scope })
    setError(message)
    if (!message) onDone()
  }

  return (
    <form className="ad-card glass ad-form" onSubmit={submit}>
      <button type="button" className="ad-back" onClick={onDone}>
        <Icon name="chevron" size={16} /> Kembali
      </button>
      <h1 className="ad-title">{editing ? `Ubah ${editing.nama}` : role === "admin" ? "Tambah admin" : "Tambah koordinator"}</h1>

      {!editing && roles.length > 1 && (
        <fieldset className="ad-chips">
          <legend>1. Peran</legend>
          {roles.map((r) => (
            <button type="button" key={r} className={role === r ? "on" : ""} onClick={() => (setRole(r), setScope([]))}>
              {ROLE_LABEL[r]}
            </button>
          ))}
        </fieldset>
      )}

      <label>
        Nama lengkap
        <input value={nama} onChange={(e) => setNama(e.target.value)} />
      </label>
      <label>
        Nama pengguna (untuk masuk)
        <input value={username} onChange={(e) => setUsername(e.target.value)} autoCapitalize="none" />
      </label>
      <label>
        Kata sandi
        <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder={editing ? "Kosongkan bila tidak diganti" : "Minimal 6 karakter"} autoComplete="new-password" />
      </label>

      <fieldset className="ad-scope">
        <legend>{role === "admin" ? "Kabupaten/kota yang dikelola" : "Desa/kelurahan yang ditugaskan"}</legend>
        {role === "admin" ? <KabPicker desa={desa} scope={scope} onChange={setScope} /> : <DesaPicker desa={desa} scope={scope} onChange={setScope} />}
      </fieldset>

      {error && <p className="ad-error" role="alert">{error}</p>}
      <div className="ad-actions">
        <button className="ad-primary" type="submit">
          Simpan
        </button>
        <button className="ad-secondary" type="button" onClick={onDone}>
          Batal
        </button>
      </div>
    </form>
  )
}

const toggle = (list: string[], code: string) => (list.includes(code) ? list.filter((c) => c !== code) : [...list, code])

function KabPicker({ desa, scope, onChange }: { desa: Desa[]; scope: string[]; onChange: (s: string[]) => void }) {
  return (
    <div className="ad-checks">
      {unique(desa, "kab").map((k) => (
        <label key={k.code}>
          <input type="checkbox" checked={scope.includes(k.code)} onChange={() => onChange(toggle(scope, k.code))} /> {k.label}
        </label>
      ))}
    </div>
  )
}

// Kabupaten → kecamatan → centang desa. Pilihan tetap tersimpan saat berpindah kecamatan.
function DesaPicker({ desa, scope, onChange }: { desa: Desa[]; scope: string[]; onChange: (s: string[]) => void }) {
  const kabs = useMemo(() => unique(desa, "kab"), [desa])
  const [kab, setKab] = useState(kabs.length === 1 ? kabs[0].code : "")
  const [kec, setKec] = useState("")
  const kecs = useMemo(() => unique(desa.filter((d) => d.kab === kab), "kec"), [desa, kab])
  const shown = desa.filter((d) => d.kec === kec)
  const allOn = shown.length > 0 && shown.every((d) => scope.includes(d.code))
  const names = new Map(desa.map((d) => [d.code, d.name]))

  return (
    <>
      {kabs.length > 1 && (
        <select aria-label="Kabupaten/kota" value={kab} onChange={(e) => (setKab(e.target.value), setKec(""))}>
          <option value="">Pilih kabupaten/kota</option>
          {kabs.map((k) => (
            <option key={k.code} value={k.code}>
              {k.label}
            </option>
          ))}
        </select>
      )}
      <select aria-label="Kecamatan" value={kec} onChange={(e) => setKec(e.target.value)} disabled={!kab}>
        <option value="">{kab ? "Pilih kecamatan" : "Pilih kabupaten/kota dulu"}</option>
        {kecs.map((k) => (
          <option key={k.code} value={k.code}>
            {k.label}
          </option>
        ))}
      </select>

      {kec && (
        <div className="ad-checks">
          <label className="all">
            <input
              type="checkbox"
              checked={allOn}
              onChange={() => onChange(allOn ? scope.filter((c) => !shown.some((d) => d.code === c)) : [...new Set([...scope, ...shown.map((d) => d.code)])])}
            />{" "}
            Pilih semua desa di kecamatan ini
          </label>
          {shown.map((d) => (
            <label key={d.code}>
              <input type="checkbox" checked={scope.includes(d.code)} onChange={() => onChange(toggle(scope, d.code))} /> {d.name}
            </label>
          ))}
        </div>
      )}

      <p className="ad-muted">{scope.length} desa/kelurahan dipilih</p>
      {scope.length > 0 && (
        <div className="ad-tags">
          {scope.map((c) => (
            <button type="button" key={c} onClick={() => onChange(toggle(scope, c))} aria-label={`Hapus ${names.get(c) ?? c}`}>
              {names.get(c) ?? c} <Icon name="x" size={12} />
            </button>
          ))}
        </div>
      )}
    </>
  )
}
