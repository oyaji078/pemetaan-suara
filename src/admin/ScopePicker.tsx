import { useMemo, useState } from "react"
import { Icon } from "../Icon"
import type { Desa } from "../data"
import { inScope, type Role, type User } from "../store"
import { unique, wilayahName } from "./shared"

export type Terisi = { kec: Record<string, string>; desa: Record<string, string> }
type Props = {
  role: Role
  value: string[]
  onChange: (v: string[]) => void
  desa: Desa[]
  actor: User
  terisi?: Terisi
  /** Kode yang sedang dibuka (kecamatan untuk akun desa, kabupaten untuk akun kecamatan): dipakai tombol "buat massal". */
  onContext?: (kode: string) => void
}

const toggle = (list: string[], code: string) => (list.includes(code) ? list.filter((c) => c !== code) : [...list, code])

/**
 * Memilih wilayah menurut peran, mulai dari kabupaten, lalu kecamatan, lalu desa. Hanya wilayah dalam cakupan pembuatnya yang tampil.
 * Pilihan tetap tersimpan saat berpindah kabupaten/kecamatan.
 */
export default function ScopePicker({ role, value, onChange, desa, actor, terisi, onContext }: Props) {
  const mine = useMemo(() => desa.filter((d) => inScope(actor, d.code)), [desa, actor])
  const kabs = useMemo(() => unique(mine, "kab"), [mine])
  const [kab, setKab] = useState(kabs.length === 1 ? kabs[0].code : "")
  const [kec, setKec] = useState("")
  const [tingkat, setTingkat] = useState<"kab" | "kec">("kab") // khusus pengamat dan pimpinan
  const kecs = useMemo(() => unique(mine.filter((d) => d.kab === kab), "kec"), [mine, kab])
  const desas = useMemo(() => mine.filter((d) => d.kec === kec), [mine, kec])
  const selectedNames = value.map((c) => ({ c, n: wilayahName(c, desa) }))

  const bebas = role === "pengamat" || role === "pimpinan" // tingkat wilayahnya dipilih saat dibuat
  const list = role === "admin" || (bebas && tingkat === "kab") ? "kab" : role === "koor_kec" || (bebas && tingkat === "kec") ? "kec" : "desa"
  const pickKab = (code: string) => (setKab(code), setKec(""), onContext?.(list === "kec" ? code : ""))
  const pickKec = (code: string) => (setKec(code), onContext?.(code))

  return (
    <div className="ad-picker2">
      {bebas && (
        <fieldset className="ad-chips">
          <legend>Tingkat wilayah</legend>
          {(["kab", "kec"] as const).map((t) => (
            <button type="button" key={t} className={tingkat === t ? "on" : ""} onClick={() => (setTingkat(t), onChange([]))}>
              {t === "kab" ? "Kabupaten/kota" : "Kecamatan"}
            </button>
          ))}
        </fieldset>
      )}

      {list === "kab" ? (
        <div className="ad-checks">
          {kabs.map((k) => (
            <label key={k.code}>
              <input type="checkbox" checked={value.includes(k.code)} onChange={() => onChange(toggle(value, k.code))} /> {k.label}
            </label>
          ))}
        </div>
      ) : (
        <>
          {kabs.length > 1 && (
            <select aria-label="Kabupaten/kota" value={kab} onChange={(e) => pickKab(e.target.value)}>
              <option value="">Pilih kabupaten/kota</option>
              {kabs.map((k) => (
                <option key={k.code} value={k.code}>{k.label}</option>
              ))}
            </select>
          )}
          {list === "kec" && kab && (
            <div className="ad-checks">
              {kecs.map((k) => (
                <label key={k.code}>
                  <input type="checkbox" checked={value.includes(k.code)} onChange={() => onChange(toggle(value, k.code))} /> {k.label}
                  {terisi?.kec[k.code] && <small className="ad-taken">sudah ada: {terisi.kec[k.code]}</small>}
                </label>
              ))}
            </div>
          )}
          {list === "desa" && (
            <>
              <select aria-label="Kecamatan" value={kec} disabled={!kab} onChange={(e) => pickKec(e.target.value)}>
                <option value="">{kab ? "Pilih kecamatan" : "Pilih kabupaten/kota dulu"}</option>
                {kecs.map((k) => (
                  <option key={k.code} value={k.code}>{k.label}</option>
                ))}
              </select>
              {kec && (
                <div className="ad-checks">
                  <label className="all">
                    <input
                      type="checkbox"
                      checked={desas.every((d) => value.includes(d.code))}
                      onChange={(e) => onChange(e.target.checked ? [...new Set([...value, ...desas.map((d) => d.code)])] : value.filter((c) => !desas.some((d) => d.code === c)))}
                    />{" "}
                    Semua desa di kecamatan ini
                  </label>
                  {desas.map((d) => (
                    <label key={d.code}>
                      <input type="checkbox" checked={value.includes(d.code)} onChange={() => onChange(toggle(value, d.code))} /> {d.name}
                      {terisi?.desa[d.code] && <small className="ad-taken">sudah ada: {terisi.desa[d.code]}</small>}
                    </label>
                  ))}
                </div>
              )}
            </>
          )}
        </>
      )}

      <p className="ad-muted">{value.length} wilayah dipilih</p>
      {selectedNames.length > 0 && (
        <div className="ad-tags">
          {selectedNames.map(({ c, n }) => (
            <button type="button" key={c} onClick={() => onChange(value.filter((x) => x !== c))} aria-label={`Hapus ${n}`}>
              {n} <Icon name="x" size={12} />
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
