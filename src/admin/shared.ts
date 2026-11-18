import { useMemo } from "react"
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

export const fmtDate = (iso: string) =>
  new Date(iso).toLocaleString("id-ID", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" })
