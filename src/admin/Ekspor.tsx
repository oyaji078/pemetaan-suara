import { useCallback, useEffect, useState } from "react"
import { api } from "../api"
import { fmt } from "../data"
import { can, type User } from "../store"
import { downloadSheets } from "../xlsxio"
import { Badge, DataTable, usePrompt } from "./ui"
import { waktuRelatif } from "./shared"

type Req = { id: string; nomor: string; pemohon: string; role: string; jenis: string; pii: boolean; alasan: string; status: string; catatan: string; penyetuju: string; dibuat: string; kedaluwarsa: string; unduhan: number; baris: number }
type Hasil = { kolom: string[]; rows: (string | number)[][]; info: { nomor: string; pemohon: string; waktu: string; alasan: string; pii: boolean } }
const STATUS: Record<string, [string, "green" | "orange" | "blue" | "red" | undefined]> = {
  menunggu: ["Menunggu persetujuan", "orange"], disetujui: ["Disetujui", "green"], ditolak: ["Ditolak", "red"], kedaluwarsa: ["Kedaluwarsa", undefined], langsung: ["Langsung", "blue"],
}
const JENIS = { pendukung: "Pendukung", beasiswa: "Penerima beasiswa" } as const

/** Unduh data dengan lembar "Info unduhan" (pengunduh, waktu, alasan, nomor) dan penjaga rumus: sel diawali = + - @ diberi tanda kutip. */
async function simpan(h: Hasil, jenis: string) {
  const aman = (v: string | number) => (typeof v === "string" && /^[=+\-@\t\r]/.test(v) ? `'${v}` : v)
  const tgl = new Date().toISOString().slice(0, 10)
  await downloadSheets(`${jenis}_${tgl}_${h.info.nomor}.xlsx`, [
    { name: "Data", rows: [h.kolom, ...h.rows.map((r) => r.map(aman))] },
    { name: "Info unduhan", rows: [["Nomor", h.info.nomor], ["Diunduh oleh", h.info.pemohon], ["Waktu", h.info.waktu], ["Alasan", h.info.alasan], ["Memuat data pribadi", h.info.pii ? "Ya" : "Tidak"], ["Catatan", "Berkas ini rahasia dan tercatat atas nama pengunduh. Dilarang disebarkan."]] },
  ])
}

/** Ekspor data terkendali: Superadmin langsung; akun lain mengajukan dan atasan menyetujui (berlaku 24 jam, 2 kali unduh). */
export default function Ekspor({ user }: { user: User }) {
  const langsung = can(user, "ekspor.langsung")
  const penyetuju = can(user, "ekspor.setujui")
  const [tab, setTab] = useState<"buat" | "saya" | "putus">("buat")
  const [jenis, setJenis] = useState<"pendukung" | "beasiswa">("pendukung")
  const [pii, setPii] = useState(false)
  const [alasan, setAlasan] = useState("")
  const [info, setInfo] = useState<{ baris: number; batas: number } | null>(null)
  const [msg, setMsg] = useState<{ ok: boolean; teks: string } | null>(null)
  const [busy, setBusy] = useState(false)
  const [data, setData] = useState<{ saya: Req[]; putus: Req[] } | null>(null)
  const { minta, dialog } = usePrompt()
  const muat = useCallback(() => api<{ saya: Req[]; putus: Req[] }>("GET", "/api/ekspor").then(({ data: d }) => d.saya && setData(d)), [])
  useEffect(() => void muat(), [muat])
  useEffect(() => void api<{ baris: number; batas: number }>("GET", `/api/ekspor/hitung?jenis=${jenis}`).then(({ data: d }) => setInfo(d)), [jenis])

  async function buat() {
    setBusy(true)
    setMsg(null)
    const { data: d } = await api<Hasil & { langsung: boolean }>("POST", "/api/ekspor", { jenis, alasan, pii })
    setBusy(false)
    if (d.error) return setMsg({ ok: false, teks: d.error })
    if (d.langsung) {
      await simpan(d as Hasil, jenis)
      setMsg({ ok: true, teks: "Berkas diunduh. Pengunduhan ini tercatat di log." })
    } else {
      setMsg({ ok: true, teks: "Permintaan terkirim. Atasan Anda perlu menyetujuinya; setelah itu Anda bisa mengunduh di tab Permintaan saya (berlaku 24 jam)." })
      setTab("saya")
    }
    setAlasan("")
    muat()
  }
  async function unduh(r: Req) {
    const { data: d } = await api<Hasil>("GET", `/api/ekspor/${r.id}/data`)
    if (d.error) return setMsg({ ok: false, teks: d.error })
    await simpan(d as Hasil, r.jenis)
    muat()
  }
  const putus = async (r: Req, aksi: "setujui" | "tolak", body: unknown) => {
    const { data: d } = await api("POST", `/api/ekspor/${r.id}/${aksi}`, body)
    if (d.error) setMsg({ ok: false, teks: d.error })
    muat()
  }
  const kolomReq = (r: Req, mode: "saya" | "putus") => [
    { key: "no", head: "Nomor", className: "nowrap mono", cell: (x: Req) => x.nomor },
    ...(mode === "putus" ? [{ key: "p", head: "Pemohon", cell: (x: Req) => x.pemohon }] : []),
    { key: "j", head: "Data", cell: (x: Req) => (<>{JENIS[x.jenis as keyof typeof JENIS]}<small>{fmt(x.baris)} baris{x.pii ? " · memuat data pribadi" : ""}</small></>) },
    { key: "a", head: "Alasan", cell: (x: Req) => (<>{x.alasan}{x.catatan && <small>Catatan: {x.catatan}</small>}</>) },
    { key: "s", head: "Status", cell: (x: Req) => <Badge tone={STATUS[x.status]?.[1]}>{STATUS[x.status]?.[0] ?? x.status}</Badge> },
    { key: "w", head: "Diajukan", className: "nowrap", cell: (x: Req) => waktuRelatif(x.dibuat) },
    { key: "aksi", head: <span className="ad-sr">Aksi</span>, className: "aksi", cell: (x: Req) => mode === "saya" ? (
      x.status === "disetujui" && new Date(x.kedaluwarsa).getTime() > Date.now() && x.unduhan < 2
        ? <button className="ad-primary ad-sm" onClick={() => unduh(x)}>Unduh ({2 - x.unduhan} kali lagi)</button>
        : x.status === "disetujui" ? <span className="ad-muted">Habis</span> : null
    ) : x.status === "menunggu" ? (
      <div className="ad-actions">
        <button className="ad-primary ad-sm" onClick={() => putus(x, "setujui", {})}>Setujui</button>
        {x.pii && <button className="ad-secondary ad-sm" onClick={() => putus(x, "setujui", { pii: false })}>Setujui tanpa data pribadi</button>}
        <button className="ad-secondary ad-sm" onClick={() => minta("Tolak permintaan", "Alasan penolakan", "Tolak", (t) => putus(x, "tolak", { catatan: t }))}>Tolak</button>
      </div>
    ) : null },
  ]

  return (
    <>
      <div className="ad-head">
        <div>
          <h1 className="ad-title">Ekspor data</h1>
          <p className="ad-sub">{langsung ? "Sebagai Superadmin Anda mengunduh langsung; alasan tercatat." : "Pengajuan disetujui atasan dulu. Berlaku 24 jam, maksimal 2 kali unduh."} Semua unduhan tercatat di log.</p>
        </div>
      </div>
      <div className="ad-chips" role="tablist" aria-label="Bagian ekspor">
        <button role="tab" aria-selected={tab === "buat"} className={tab === "buat" ? "on" : ""} onClick={() => setTab("buat")}>Buat ekspor</button>
        <button role="tab" aria-selected={tab === "saya"} className={tab === "saya" ? "on" : ""} onClick={() => setTab("saya")}>Permintaan saya{data && data.saya.length > 0 && ` (${data.saya.length})`}</button>
        {penyetuju && <button role="tab" aria-selected={tab === "putus"} className={tab === "putus" ? "on" : ""} onClick={() => setTab("putus")}>Persetujuan{data && data.putus.filter((r) => r.status === "menunggu").length > 0 && ` (${data.putus.filter((r) => r.status === "menunggu").length})`}</button>}
      </div>
      {msg && <p className={msg.ok ? "ad-info" : "ad-error"} role="status">{msg.teks}</p>}

      {tab === "buat" && (
        <form className="ad-card ad-form" style={{ maxWidth: 720 }} onSubmit={(e) => (e.preventDefault(), buat())}>
          <div className="ad-formgrid">
            <label>
              Data yang diekspor
              <select value={jenis} onChange={(e) => setJenis(e.target.value as typeof jenis)}>
                <option value="pendukung">Pendukung</option>
                <option value="beasiswa">Penerima beasiswa</option>
              </select>
            </label>
            <div>
              <span style={{ fontSize: 13, fontWeight: 600, color: "var(--ink-2)" }}>Jumlah baris</span>
              <p style={{ margin: "6px 0 0" }}><strong>{info ? fmt(info.baris) : "…"}</strong> <span className="ad-muted">di wilayah Anda (maks. {info ? fmt(info.batas) : "…"} per ekspor)</span></p>
            </div>
            <label className="ad-consent full">
              <input type="checkbox" checked={pii} onChange={(e) => setPii(e.target.checked)} />
              Sertakan data pribadi (NIK utuh, No. KK, tanggal lahir, HP, alamat). Bila tidak dicentang, nama tetap ada tetapi data pribadi dibuang.
            </label>
            <label className="full">
              Alasan unduhan (wajib)
              <textarea rows={3} value={alasan} onChange={(e) => setAlasan(e.target.value)} placeholder="mis. Laporan bulanan ke pengurus kabupaten" maxLength={255} />
            </label>
          </div>
          {pii && <p className="ad-warn">Berkas dengan data pribadi bersifat rahasia dan tercatat atas nama Anda. Jangan disebarkan atau diunggah ke layanan lain.</p>}
          <div className="ad-actions">
            <button className="ad-primary" type="submit" disabled={busy || alasan.trim().length < 10 || !info?.baris}>{busy ? "Memproses…" : langsung ? "Unduh sekarang (.xlsx)" : "Ajukan unduhan"}</button>
          </div>
        </form>
      )}
      {tab === "saya" && <DataTable caption="Permintaan ekspor saya" rows={data?.saya ?? []} rowKey={(r) => r.id} loading={!data} empty="Belum ada permintaan." cols={kolomReq(null as unknown as Req, "saya")} />}
      {tab === "putus" && <DataTable caption="Permintaan menunggu keputusan" rows={data?.putus ?? []} rowKey={(r) => r.id} loading={!data} empty="Tidak ada permintaan dari bawahan Anda." cols={kolomReq(null as unknown as Req, "putus")} />}
      {dialog}
    </>
  )
}
