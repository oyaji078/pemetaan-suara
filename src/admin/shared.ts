import { useEffect, useMemo, useRef } from "react"
import { useDesaIndex, type Desa } from "../data"
import { inScope, type User } from "../store"

/** Desa/kelurahan yang boleh dikelola `user`. undefined = memuat, null = gagal. */
export function useMyDesa(user: User) {
  const all = useDesaIndex()
  return useMemo(() => all?.filter((d) => inScope(user, d.code)) ?? all, [all, user])
}

export const unique = (list: Desa[], key: "kab" | "kec") => {
  const name = key === "kab" ? "kabName" : "kecName"
  return [...new Map(list.map((d) => [d[key], d[name]])).entries()]
    .map(([code, label]) => ({ code, label }))
    .sort((a, b) => a.label.localeCompare(b.label))
}

export const goto = (hash: string) => {
  location.hash = hash
}

/** Tombol Kembali peramban menutup sub-layar (formulir, impor, dll.), bukan meninggalkan halaman. `kunci` = "" bila tak ada sub-layar. */
export function useKembaliMenutup(kunci: string, tutup: () => void) {
  const ref = useRef(tutup)
  ref.current = tutup
  const dibuka = useRef(false)
  useEffect(() => {
    if (!kunci) {
      // ditutup lewat tombol di layar: buang entri riwayat tambahannya
      if (dibuka.current && history.state?.sub) history.back()
      dibuka.current = false
      return
    }
    dibuka.current = true
    if (!history.state?.sub) history.pushState({ sub: true }, "")
    const pop = () => ref.current()
    addEventListener("popstate", pop)
    return () => removeEventListener("popstate", pop)
  }, [kunci])
}

export const fmtDate = (iso: string) =>
  new Date(iso).toLocaleString("id-ID", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" })

const p2 = (n: number) => String(n).padStart(2, "0")
/** Tanggal dan jam LOKAL perangkat (bukan UTC): kunjungan malam hari tidak boleh jatuh ke hari berikutnya. */
export const todayLocal = () => {
  const d = new Date()
  return `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`
}
export const nowHM = () => {
  const d = new Date()
  return `${p2(d.getHours())}:${p2(d.getMinutes())}`
}
export const shiftDay = (iso: string, days: number) => {
  const d = new Date(iso + "T00:00:00")
  d.setDate(d.getDate() + days)
  return `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`
}
export const hari = (iso: string) => new Date(iso + "T00:00:00").toLocaleDateString("id-ID", { weekday: "long", day: "numeric", month: "long", year: "numeric" })

/** Nama wilayah dari kode (kabupaten 6 karakter, kecamatan 9, desa 12) memakai daftar desa. */
export function wilayahName(code: string, desa: Desa[]): string {
  if (code.length === 6) return desa.find((d) => d.kab === code)?.kabName ?? code
  if (code.length === 9) return desa.find((d) => d.kec === code)?.kecName ?? code
  return desa.find((d) => d.code === code)?.name ?? code
}
/** Ringkas daftar wilayah: "Pancor, Rakam" atau "Pancor, Rakam, +3". */
export const wilayahText = (scope: string[], desa: Desa[], max = 2) =>
  scope.length === 0 ? "Seluruh NTB" : scope.slice(0, max).map((c) => wilayahName(c, desa)).join(", ") + (scope.length > max ? `, +${scope.length - max}` : "")

/** Waktu relatif: "baru saja", "5 menit lalu", "kemarin 14:03", lalu tanggal. */
export function waktuRelatif(iso: string | number) {
  const t = new Date(iso).getTime()
  const d = Date.now() - t
  if (d < 60_000) return "baru saja"
  if (d < 3600_000) return `${Math.floor(d / 60_000)} menit lalu`
  if (d < 86_400_000) return `${Math.floor(d / 3600_000)} jam lalu`
  return new Date(t).toLocaleString("id-ID", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })
}
