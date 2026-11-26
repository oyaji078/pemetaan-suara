// Parser NIK: 6 digit wilayah (prov 2 + kab 2 + kec 2), tgl lahir DDMMYY (perempuan DD+40), 4 digit urut.
// NIK TIDAK memuat desa/RT. Kecamatan di NIK = tempat NIK pertama terbit, bisa beda dari alamat KTP sekarang.
import wilayah from "./nik-wilayah.json" with { type: "json" };

const MAP = wilayah as { kab: Record<string, string>; kec: Record<string, string> };

export type NikInfo =
  | {
      ok: true;
      nik: string;
      /** kode BPS (sama dengan kode di peta), null bila di luar NTB / kecamatan tak dikenal */
      kab: string | null;
      kec: string | null;
      jk: "L" | "P";
      lahir: string; // yyyy-mm-dd
      usia: number;
      warnings: string[];
    }
  | { ok: false; error: string };

export function parseNik(input: string, today = new Date()): NikInfo {
  const nik = input.replace(/\s/g, "");
  if (!/^\d{16}$/.test(nik)) return { ok: false, error: "NIK harus 16 digit angka" };
  if (nik.slice(12) === "0000") return { ok: false, error: "Nomor urut NIK tidak valid" };

  let dd = +nik.slice(6, 8);
  const mm = +nik.slice(8, 10);
  const yy = +nik.slice(10, 12);
  const jk = dd > 40 ? "P" : "L";
  if (jk === "P") dd -= 40;
  // shortcut: pivot 2 digit tahun = tahun sekarang; orang kelahiran >100 tahun lalu terbaca salah, ganti bila perlu.
  const year = yy <= today.getFullYear() % 100 ? 2000 + yy : 1900 + yy;
  const d = new Date(Date.UTC(year, mm - 1, dd));
  if (d.getUTCFullYear() !== year || d.getUTCMonth() !== mm - 1 || d.getUTCDate() !== dd)
    return { ok: false, error: "Tanggal lahir di NIK tidak valid" };

  let usia = today.getFullYear() - year;
  if (today.getMonth() < mm - 1 || (today.getMonth() === mm - 1 && today.getDate() < dd)) usia--;

  const warnings: string[] = [];
  let kab: string | null = null;
  let kec: string | null = null;
  if (nik.slice(0, 2) !== "52") warnings.push("Bukan NIK Nusa Tenggara Barat");
  else {
    kab =MAP.kab[nik.slice(0, 4)] ?? null;
    kec = MAP.kec[nik.slice(0, 6)] ?? null;
    if (!kec) warnings.push("Kecamatan di NIK tidak dikenal (mungkin kecamatan baru), pilih desa manual");
  }
  if (usia > 110) warnings.push("Usia lebih dari 110 tahun, periksa tahun lahir");

  const lahir = `${year}-${String(mm).padStart(2, "0")}-${String(dd).padStart(2, "0")}`;
  return { ok: true, nik, kab, kec, jk, lahir, usia, warnings };
}

/** 5203••••••••1234 */
export const maskNik = (nik: string) => nik.slice(0, 4) + "•".repeat(8) + nik.slice(-4);

/**
 * Nilai sel Excel -> NIK. Excel membulatkan angka ke 15 digit signifikan, jadi NIK yang
 * tersimpan sebagai angka (mis. 5.20307E+15) sudah rusak dan tidak bisa dipulihkan.
 */
export function nikFromCell(v: unknown): { nik?: string; rusak?: boolean } {
  if (typeof v === "number") return { rusak: true };
  const s = String(v ?? "").trim().replace(/^'/, "");
  if (/^\d+(\.\d+)?e\+?\d+$/i.test(s)) return { rusak: true };
  const digits = s.replace(/[\s.-]/g, "");
  return /^\d{16}$/.test(digits) ? { nik: digits } : {};
}
