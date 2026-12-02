// Mengisi tabel `wilayah` dari berkas batas di public/geo. Kode lama tidak pernah dihapus (data lama tetap menunjuk ke sana).
import { createHash } from "node:crypto"
import { readdirSync, readFileSync } from "node:fs"
import type { Db } from "./db.ts"

type Fitur = { properties: { code: string; name: string; parent: string; level: number } }

/** Jumlah baris yang ditulis; 0 bila peta belum berubah sejak pengisian terakhir (dikenali dari MANIFEST.json). */
export async function isiWilayah(db: Db, geo = new URL("../../public/geo/", import.meta.url)) {
  const sidik = createHash("sha256").update(readFileSync(new URL("MANIFEST.json", geo))).digest("hex")
  if ((await db.all("SELECT nama FROM wilayah WHERE kode = '_peta'"))[0]?.nama === sidik) return 0
  const berkas = ["adm2.geojson", ...["adm3", "adm4", "adm5"].flatMap((d) => readdirSync(new URL(d + "/", geo)).filter((f) => f.endsWith(".geojson")).map((f) => `${d}/${f}`))]
  const baris = berkas.flatMap((f) => (JSON.parse(readFileSync(new URL(f, geo), "utf8")).features as Fitur[]).map((x) => x.properties))
  for (let i = 0; i < baris.length; i += 1000) {
    const bagian = baris.slice(i, i + 1000)
    await db.run(
      `INSERT INTO wilayah (kode, tingkat, nama, induk) VALUES ${bagian.map(() => "(?,?,?,?)").join(",")} ON DUPLICATE KEY UPDATE nama = VALUES(nama), induk = VALUES(induk)`,
      bagian.flatMap((p) => [p.code, p.level, p.name.slice(0, 160), p.parent]),
    )
  }
  // Ditulis TERAKHIR: pengisian yang terputus diulang penuh pada nyala berikutnya.
  await db.run("INSERT INTO wilayah (kode, tingkat, nama, induk) VALUES ('_peta', 0, ?, '') ON DUPLICATE KEY UPDATE nama = VALUES(nama)", [sidik])
  return baris.length
}
