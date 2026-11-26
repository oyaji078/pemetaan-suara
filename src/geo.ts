import { loadChildren, type Desa, type RegionFeature } from "./data"
import { labelPoint, pointInGeometry, type Geometry } from "../shared/geo.ts"

const geom = (f: RegionFeature) => f.geometry as unknown as Geometry
// loadChildren hanya membaca properties.code dan properties.level dari induknya.
const parent = (code: string, level: 1 | 2 | 3 | 4) => ({ properties: { code, level } }) as unknown as RegionFeature

/** Kode desa/kelurahan yang memuat titik ini (kabupaten → kecamatan → desa, memakai berkas batas yang sama dengan peta); null bila di luar batas. */
export async function locateDesa(lat: number, lng: number): Promise<string | null> {
  const within = (fs: RegionFeature[] | null) => fs?.find((f) => pointInGeometry(lng, lat, geom(f)))
  const prov = (await loadChildren(null))?.[0]
  const kab = prov && within(await loadChildren(prov))
  const kec = kab && within(await loadChildren(kab))
  const desa = kec && within(await loadChildren(kec))
  return desa?.properties.code ?? null
}

/** [lat, lng] titik di dalam desa untuk penanda rute bila kunjungan dicatat tanpa GPS. */
export async function desaCenter(d: Desa): Promise<[number, number] | null> {
  const f = (await loadChildren(parent(d.kec, 3)))?.find((x) => x.properties.code === d.code)
  if (!f) return null
  const [x, y] = labelPoint(geom(f))
  return [y, x]
}
