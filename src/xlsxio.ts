import type { Cell } from "../shared/impor.ts"

export type Sheet = { name: string; rows: Cell[][] }

/**
 * .xlsx/.xls/.csv -> lembar berisi baris mentah. Sel teks tetap teks (NIK yang disimpan sebagai Teks utuh), sel angka tetap angka
 * (NIK angka sudah dibulatkan Excel dan akan ditandai rusak). `raw: true` menjaga CSV tidak diubah jadi angka oleh pustakanya.
 * Dimuat malas: pustaka xlsx besar dan hanya dipakai saat impor.
 */
export async function readWorkbook(buf: ArrayBuffer): Promise<Sheet[]> {
  const XLSX = await import("xlsx")
  const wb = XLSX.read(buf, { type: "array", raw: true })
  return wb.SheetNames.map((name) => ({
    name,
    rows: XLSX.utils.sheet_to_json<Cell[]>(wb.Sheets[name], { header: 1, raw: true, defval: "", blankrows: false }),
  }))
}

/** Unduh baris (dengan judul) sebagai .xlsx. */
export async function downloadRows(filename: string, rows: Cell[][]) {
  const XLSX = await import("xlsx")
  const wb = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows), "Bermasalah")
  XLSX.writeFile(wb, filename)
}

/** Unduh beberapa lembar sebagai satu .xlsx (mis. Data + Info unduhan). */
export async function downloadSheets(filename: string, sheets: { name: string; rows: Cell[][] }[]) {
  const XLSX = await import("xlsx")
  const wb = XLSX.utils.book_new()
  for (const s of sheets) XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(s.rows), s.name)
  XLSX.writeFile(wb, filename)
}
