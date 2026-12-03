// Menyimpan hasil ekspor sebagai Excel, atau membukanya di dialog cetak (pilih "Simpan sebagai PDF").
import { downloadSheets } from "../xlsxio"

export type HasilEkspor = { kolom: string[]; rows: (string | number)[][]; info: { nomor: string; pemohon: string; waktu: string; alasan: string; pii: boolean } }
export type Format = "excel" | "pdf"

const keterangan = (h: HasilEkspor): [string, string][] => [
  ["Nomor", h.info.nomor], ["Diunduh oleh", h.info.pemohon], ["Waktu", new Date(h.info.waktu).toLocaleString("id-ID")], ["Alasan", h.info.alasan],
  ["Memuat data pribadi", h.info.pii ? "Ya" : "Tidak"], ["Jumlah baris", String(h.rows.length)], ["Catatan", "Berkas ini rahasia dan tercatat atas nama pengunduh. Dilarang disebarkan."],
]

/** Halaman cetak dibuat dari simpul DOM (textContent), jadi isi data tidak pernah ditafsirkan sebagai HTML. */
function cetak(h: HasilEkspor, judul: string) {
  const el = <K extends keyof HTMLElementTagNameMap>(tag: K, teks = "") => Object.assign(document.createElement(tag), { textContent: teks })
  const wadah = el("div")
  wadah.id = "cetak"
  const info = el("p")
  info.textContent = keterangan(h).map(([a, b]) => `${a}: ${b}`).join(" | ")
  const tabel = el("table")
  const baris = (isi: (string | number)[], tag: "th" | "td") => {
    const tr = el("tr")
    tr.append(...isi.map((v) => el(tag, String(v))))
    return tr
  }
  const kepala = el("thead")
  kepala.append(baris(h.kolom, "th"))
  const badan = el("tbody")
  badan.append(...h.rows.map((r) => baris(r, "td")))
  tabel.append(kepala, badan)
  const gaya = el("style", `#cetak { display: none } @media print { @page { size: A4 landscape; margin: 10mm } body { background: #fff !important } body > *:not(#cetak) { display: none !important } #cetak { display: block; font: 9px Arial, sans-serif; color: #000 }
    #cetak table { width: 100%; border-collapse: collapse } #cetak th, #cetak td { border: 1px solid #777; padding: 2px 4px; text-align: left; vertical-align: top; overflow-wrap: anywhere } #cetak thead { display: table-header-group } }`)
  wadah.append(gaya, el("h1", judul), info, tabel)
  document.body.append(wadah)
  addEventListener("afterprint", () => wadah.remove(), { once: true })
  print()
}

export async function simpanEkspor(h: HasilEkspor, jenis: string, format: Format = "excel") {
  const judul = jenis === "beasiswa" ? "Penerima beasiswa" : "Relawan"
  if (format === "pdf") return cetak(h, judul)
  // Penjaga rumus: sel diawali = + - @ diberi tanda kutip.
  const aman = (v: string | number) => (typeof v === "string" && /^[=+\-@\t\r]/.test(v) ? `'${v}` : v)
  await downloadSheets(`${jenis}_${new Date().toISOString().slice(0, 10)}_${h.info.nomor}.xlsx`, [
    { name: "Data", rows: [h.kolom, ...h.rows.map((r) => r.map(aman))] },
    { name: "Info unduhan", rows: keterangan(h) },
  ])
}
