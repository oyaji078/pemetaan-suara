// Geometri GeoJSON sederhana, tanpa dependensi: titik-dalam-poligon dan titik tengah. Dipakai klien (isi desa dari koordinat,
// penanda rute) dan diuji dengan batas desa asli.
export type Pos = [number, number] // [lng, lat]
export type Geometry = { type: "Polygon"; coordinates: Pos[][] } | { type: "MultiPolygon"; coordinates: Pos[][][] }

const polygons = (g: Geometry): Pos[][][] => (g.type === "Polygon" ? [g.coordinates] : g.coordinates)

function inRing(x: number, y: number, ring: Pos[]) {
  let inside = false
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j]
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside
  }
  return inside
}

/** Di dalam poligon: cincin luar ya, lubang tidak. */
export const pointInGeometry = (x: number, y: number, g: Geometry) =>
  polygons(g).some(([outer, ...holes]) => inRing(x, y, outer) && !holes.some((h) => inRing(x, y, h)))

function area(ring: Pos[]) {
  let a = 0
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) a += ring[j][0] * ring[i][1] - ring[i][0] * ring[j][1]
  return a / 2
}

/**
 * Titik tengah yang PASTI di dalam wilayah (untuk penanda). Mulai dari titik berat poligon terluas; bila jatuh di luar
 * (wilayah cekung/berbentuk bulan sabit), ambil tengah garis terpanjang di lintang itu yang berada di dalam wilayah.
 */
export function labelPoint(g: Geometry): Pos {
  const biggest = polygons(g).reduce((b, p) => (Math.abs(area(p[0])) > Math.abs(area(b[0])) ? p : b))
  const ring = biggest[0]
  const a = area(ring)
  let cx = 0, cy = 0
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const f = ring[j][0] * ring[i][1] - ring[i][0] * ring[j][1]
    cx += (ring[j][0] + ring[i][0]) * f
    cy += (ring[j][1] + ring[i][1]) * f
  }
  const c: Pos = a ? [cx / (6 * a), cy / (6 * a)] : ring[0]
  if (pointInGeometry(c[0], c[1], g)) return c

  const xs: number[] = []
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j]
    if (yi > c[1] !== yj > c[1]) xs.push(((xj - xi) * (c[1] - yi)) / (yj - yi) + xi)
  }
  xs.sort((p, q) => p - q)
  let best: Pos = ring[0], width = -1
  for (let k = 0; k + 1 < xs.length; k += 2) {
    const mid = (xs[k] + xs[k + 1]) / 2
    if (xs[k + 1] - xs[k] > width && pointInGeometry(mid, c[1], g)) (width = xs[k + 1] - xs[k]), (best = [mid, c[1]])
  }
  return best
}
