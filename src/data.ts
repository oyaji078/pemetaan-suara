import { useEffect, useState } from "react"
import type { Feature, FeatureCollection, Geometry } from "geojson"
import { getState } from "./store.ts"
import { labelPoint } from "../shared/geo.ts"

export type Level = 1 | 2 | 3 | 4 | 5 
export type RegionProps = {
  code: string // kode wilayah BPS (pcode), identitas utama
  name: string
  parent: string // kode wilayah induk
  level: Level
}
export type RegionFeature = Feature<Geometry, RegionProps>
/** Hitungan orang di satu wilayah. `percent` = total dibanding wilayah setingkat terbanyak di bawah induk yang sama (0–100), untuk warna peta. */
export type Stat = { total: number; percent: number; count: number }
export type Status = "prioritas" | "potensial" | "kuat"

export const LEVEL_NAMES: Record<Level, string> = {
  1: "Provinsi",
  2: "Kabupaten/Kota",
  3: "Kecamatan",
  4: "Desa/Kelurahan",
  5: "SLS (RT/RW/Dusun)",
}

export const levelLabel = (r: RegionProps) => LEVEL_NAMES[r.level]

// ---------------------------------------------------------------------------
// STATISTIK dari register pendukung (server menghitung per desa; lihat store.ts `orang`).
// Desa ke atas dihitung dari hitungan per desa (tanpa penjumlahan ganda); SLS (RT/dusun) dari hitungan per SLS,
// yang hanya memuat relawan yang SLS-nya diisi. Server menentukan siapa boleh melihat apa.
// ---------------------------------------------------------------------------
const PARENT_LEN: Record<number, number> = { 6: 4, 9: 6, 12: 9, 16: 12 } // panjang kode induk menurut panjang kode wilayah

let maxCache = { rev: -1, byKey: new Map<string, number>() }
const hitunganUntuk = (code: string) => (code.length > 12 ? getState().sls : getState().orang)
/** Total terbesar di antara wilayah setingkat (kode sama panjang) di bawah induk yang sama. */
function topSibling(code: string): number {
  const { rev } = getState()
  if (maxCache.rev !== rev) maxCache = { rev, byKey: new Map() }
  const parent = PARENT_LEN[code.length] === undefined ? "" : code.slice(0, PARENT_LEN[code.length])
  const key = `${code.length}|${parent}`
  let top = maxCache.byKey.get(key)
  if (top === undefined) {
    const sums = new Map<string, number>()
    for (const [village, o] of Object.entries(hitunganUntuk(code)))
      if (village.startsWith(parent)) sums.set(village.slice(0, code.length), (sums.get(village.slice(0, code.length)) ?? 0) + o)
    top = Math.max(0, ...sums.values())
    maxCache.byKey.set(key, top)
  }
  return top
}

/** Agregat seluruh desa/kelurahan berdata di bawah `code` ("" = semua). */
export function statsFor(code: string): Stat | null {
  let total = 0
  let count = 0
  for (const [village, o] of Object.entries(hitunganUntuk(code))) {
    if (!village.startsWith(code)) continue
    total += o
    count++
  }
  if (!total) return null
  const top = topSibling(code)
  return { total, count, percent: top ? Math.max(1, Math.round((total * 100) / top)) : 100 }
}

export const statusOf = (percent: number): Status =>
  percent < 35 ? "prioritas" : percent < 50 ? "potensial" : "kuat"

export const STATUS_LABEL: Record<Status, string> = {
  prioritas: "Prioritas",
  potensial: "Potensial",
  kuat: "Kuat",
}

// Gradasi warna polygon berdasarkan persentase capaian. Batas 35 dan 50
// sengaja sama dengan batas status di atas.
export const BINS = [
  { max: 25, color: "#b8433a", label: "< 25%" },
  { max: 35, color: "#dd7f5c", label: "25–34%" },
  { max: 50, color: "#e6b85c", label: "35–49%" },
  { max: 60, color: "#86bf86", label: "50–59%" },
  { max: Infinity, color: "#2f8f5f", label: "≥ 60%" },
]
export const colorFor = (percent: number) => BINS.find((b) => percent < b.max)!.color
export const NEUTRAL_COLOR = "#9aa8a0"
export const SELECTED_COLOR = "#1f5f8b"
// Warna garis per peta dasar: hijau/biru gelap hilang di citra satelit, jadi di sana kuning bertepi gelap.
export const GARIS = {
  jalan: { batas: "#6a1b9a", induk: "#38006b", dipilih: SELECTED_COLOR, kunjungan: "#0b7285" },
  satelit: { batas: "#ffe500", induk: "#ffffff", dipilih: "#00e5ff", kunjungan: "#ff4fd8" },
}

export const fmt = (n: number) => n.toLocaleString("id-ID")

// ---------------------------------------------------------------------------
// BATAS WILAYAH — GeoJSON statis di public/geo (lihat scripts/extract-ntb.mjs)
// ---------------------------------------------------------------------------
const GEO_VERSION = "4"
// Cache terbatas: menjelajah ratusan desa (file SLS) tidak membuat memori terus naik.
const CACHE_LIMIT = 40
const cache = new Map<string, Promise<RegionFeature[] | null>>()

function fetchGeo(file: string) {
  let p = cache.get(file)
  if (p) {
    cache.delete(file) // pindahkan ke posisi "paling baru dipakai"
  } else {
    // ?v= : naikkan GEO_VERSION setiap data di public/geo diganti, agar cache lama tidak terpakai
    p = fetch(`${import.meta.env.BASE_URL}geo/${file}?v=${GEO_VERSION}`)
      // File yang tidak ada bisa dijawab 404 atau halaman HTML (SPA fallback);
      // keduanya berarti "data batas belum tersedia".
      .then((r) => (r.ok ? (r.json() as Promise<FeatureCollection>) : null))
      .then((fc) => (fc?.features as RegionFeature[] | undefined) ?? null)
      .catch(() => null)
  }
  cache.set(file, p)
  if (cache.size > CACHE_LIMIT) cache.delete(cache.keys().next().value!)
  return p
}

// File berisi anak-anak wilayah `code` di tingkat `level`; dipecah per induk:
// kabupaten → adm3/<kab>, kecamatan → adm4/<kec>, desa → adm5/<desa> (SLS BPS Wilkerstat).
const childFile = (code: string, level: Level) =>
  level === 1 ? "adm2.geojson" : level === 2 ? `adm3/${code}.geojson` : level === 3 ? `adm4/${code}.geojson` : `adm5/${code}.geojson`

/** Anak wilayah langsung dari `parent` (null = tingkat provinsi). null = tidak ada anak (SLS adalah tingkat terkecil; desa tanpa data SLS juga null). */
export async function loadChildren(parent: RegionFeature | null): Promise<RegionFeature[] | null> {
  if (!parent) return fetchGeo("adm1.geojson")
  const { code, level } = parent.properties
  if (level === 5) return null
  const kids = (await fetchGeo(childFile(code, level)))?.filter((f) => f.properties.parent === code)
  return kids?.length ? kids : null
}

/** undefined = sedang memuat / dilewati, null = data batas belum tersedia. */
export function useChildren(parent: RegionFeature | null | undefined) {
  const key = parent === undefined ? "-" : (parent?.properties.code ?? "root")
  const [state, setState] = useState<{ key: string; kids: RegionFeature[] | null }>()
  useEffect(() => {
    if (parent === undefined) return
    let live = true
    loadChildren(parent).then((kids) => live && setState({ key, kids }))
    return () => {
      live = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])
  return state && state.key === key ? state.kids : undefined
}

/** Menyusun rantai wilayah dari daftar kode (provinsi → ... ). */
export async function resolvePath(codes: string[]) {
  // Semua file yang dibutuhkan bisa ditebak dari kodenya: unduh paralel, bukan berantai.
  fetchGeo("adm1.geojson")
  codes.forEach((code, i) => i < 4 && fetchGeo(childFile(code, (i + 1) as Level)))
  const path: RegionFeature[] = []
  for (const code of codes) {
    const hit = (await loadChildren(path.at(-1) ?? null))?.find((f) => f.properties.code === code)
    if (!hit) break
    path.push(hit)
  }
  return path
}

// ---------------------------------------------------------------------------
// TITIK DESA: untuk linimasa pengunjung, yang tidak pernah menerima titik lokasi kunjungan.
export async function pusatDesa(codes: string[]) {
  const dicari = new Set(codes)
  const hasil = new Map<string, [number, number]>() // [lat, lng]
  await Promise.all(
    [...new Set(codes.map((c) => c.slice(0, 9)))].map(async (kec) => {
      for (const f of (await fetchGeo(`adm4/${kec}.geojson`)) ?? [])
        if (dicari.has(f.properties.code)) {
          const [lng, lat] = labelPoint(f.geometry as Parameters<typeof labelPoint>[0]) // batas desa selalu (Multi)Polygon
          hasil.set(f.properties.code, [lat, lng])
        }
    }),
  )
  return hasil
}

// ---------------------------------------------------------------------------
// DAFTAR DESA/KELURAHAN (tanpa geometri) untuk halaman admin: kecil dan cepat dimuat.
// ---------------------------------------------------------------------------
/** SLS (RT/dusun/lingkungan) satu desa, dari berkas batas yang sama dengan peta. */
export const loadSls = async (desa: string) =>
  ((await fetchGeo(`adm5/${desa}.geojson`)) ?? []).map((f) => ({ code: String(f.properties.code), name: String(f.properties.name) })).sort((a, b) => a.name.localeCompare(b.name, "id"))

export type Desa = { code: string; name: string; kec: string; kecName: string; kab: string; kabName: string }
let desaIndex: Promise<Desa[]> | undefined
export const loadDesaIndex = () =>
  (desaIndex ??= fetch(`${import.meta.env.BASE_URL}geo/desa-index.json?v=${GEO_VERSION}`).then((r) => {
    if (!r.ok) throw new Error("Daftar desa tidak bisa dimuat.")
    return r.json() as Promise<Desa[]>
  }))

/** undefined = sedang memuat, null = gagal dimuat. */
export function useDesaIndex() {
  const [list, setList] = useState<Desa[] | null>()
  useEffect(() => {
    loadDesaIndex().then(setList, () => setList(null))
  }, [])
  return list
}
