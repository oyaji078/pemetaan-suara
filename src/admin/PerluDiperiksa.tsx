// Antrean periksa: data yang mungkin ganda, dan jalan pintas ke data yang belum lengkap.
import { useEffect, useState } from "react"
import { api } from "../api"
import { fmt, useDesaIndex } from "../data"
import { JENIS, JENIS_LABEL, type Penerima as P, type Periksa } from "../../shared/penerima.ts"
import { can, type User } from "../store"
import { DetailPenerima } from "./Penerima"
import PenerimaForm from "./PenerimaForm"
import { DataTable, Meter, useConfirm } from "./ui"
import { useKembaliMenutup, waktuRelatif } from "./shared"

export default function PerluDiperiksa({ user }: { user: User }) {
  const [data, setData] = useState<Periksa | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [reload, setReload] = useState(0)
  const [detail, setDetail] = useState<P | null>(null)
  const [edit, setEdit] = useState<P | null>(null)
  const places = new Map((useDesaIndex() ?? []).map((d) => [d.code, d]))
  const { tanya, dialog } = useConfirm()
  useKembaliMenutup(edit ? "form" : "", () => setEdit(null))

  useEffect(() => {
    if (edit) return
    api<Periksa>("GET", "/api/penerima/periksa").then(({ data }) => (data.error ? setError(data.error) : (setError(null), setData(data))))
  }, [reload, edit])

  if (edit) return <PenerimaForm user={user} jenis={edit.jenis} id={edit.id} onOpen={() => {}} onDone={() => setEdit(null)} />

  const kirim = async (method: string, path: string, body: unknown) => {
    const { data } = await api(method, path, body)
    if (data.error) setError(data.error)
    else (setError(null), setDetail(null), setReload((n) => n + 1))
  }
  const bolehHapus = (p: P) => can(user, "hapus") && (user.role !== "koor_kec" || p.oleh === user.nama)
  const hapus = (p: P) => tanya(`Pindahkan ${p.nama} ke Sampah?`, "Data tidak hilang dan bisa dipulihkan dari menu Sampah.", "Pindahkan ke Sampah", () => kirim("DELETE", `/api/penerima/${p.id}`, {}), true)
  const bukanGanda = (rows: P[]) =>
    tanya(`${rows[0].nama}: orang yang berbeda?`, "Kelompok ini tidak ditampilkan lagi, kecuali ada data mirip yang baru.", "Ya, bukan ganda", () => kirim("POST", "/api/penerima/bukan-ganda", { ids: rows.map((r) => r.id) }))

  return (
    <>
      <div className="ad-head">
        <div>
          <h1 className="ad-title">Perlu diperiksa</h1>
          <p className="ad-sub">Data di wilayah Anda yang mungkin tercatat dua kali, dan yang isiannya belum lengkap.</p>
        </div>
      </div>
      {error && <p className="ad-error" role="alert">{error}</p>}
      {!data ? (!error && <p className="ad-muted">Memuat…</p>) : (
        <>
          <section className="ad-card glass">
            <h2 className="ad-title">Belum lengkap</h2>
            <div className="ad-actions">
              {JENIS.map((j) => (
                <a key={j} className="ad-secondary" href={`#/panel/${j === "beasiswa" ? "penerima" : "orang"}/kurang`}>{JENIS_LABEL[j]}: {fmt(data.belumLengkap[j])} data</a>
              ))}
            </div>
          </section>
          <h2 className="ad-title">Mungkin ganda ({fmt(data.totalGanda)})</h2>
          {data.totalGanda > data.ganda.length && <p className="ad-muted">Menampilkan {data.ganda.length} kelompok pertama; sisanya muncul setelah ini diselesaikan.</p>}
          {data.ganda.length === 0 && <p className="ad-info">Tidak ada nama dengan tanggal lahir yang sama.</p>}
          {data.ganda.map((g) => (
            <section key={g.rows[0].id} className="ad-card glass">
              <div className="ad-head">
                <h3>{g.rows[0].nama} · {JENIS_LABEL[g.jenis]}</h3>
                <button className="ad-secondary ad-sm" onClick={() => bukanGanda(g.rows)}>Bukan ganda</button>
              </div>
              <DataTable
                caption={`Data mirip ${g.rows[0].nama}`}
                rows={g.rows}
                rowKey={(p) => p.id}
                onRowClick={setDetail}
                empty=""
                cols={[
                  { key: "nama", head: "Nama", cell: (p) => (<><strong>{p.nama}</strong><small className="mono">{p.nik}</small></>) },
                  { key: "wil", head: "Wilayah", cell: (p) => { const d = places.get(p.desa); return <>{d ? d.name : p.desa}<small>{p.rt || p.rw ? `RT ${p.rt || "-"} / RW ${p.rw || "-"}` : ""}</small></> } },
                  { key: "hp", head: "Kontak", cell: (p) => p.hp || <span className="ad-muted">–</span> },
                  { key: "leng", head: "Kelengkapan", cell: (p) => <Meter persen={p.lengkap} title={p.kurang.join(", ")} /> },
                  { key: "oleh", head: "Diinput", cell: (p) => (<>{p.oleh}<small>diubah {waktuRelatif(p.diubah)}</small></>) },
                  { key: "aksi", head: <span className="ad-sr">Aksi</span>, className: "aksi", cell: (p) => (
                    <div className="ad-actions">
                      <button className="ad-secondary ad-sm" onClick={() => setEdit(p)}>Ubah</button>
                      {bolehHapus(p) && <button className="ad-danger ad-sm" onClick={() => hapus(p)} aria-label={`Hapus ${p.nama}`}>Hapus</button>}
                    </div>
                  ) },
                ]}
              />
            </section>
          ))}
        </>
      )}
      {dialog}
      {detail && <DetailPenerima user={user} p={detail} place={places.get(detail.desa)} onClose={() => setDetail(null)} onEdit={() => (setEdit(detail), setDetail(null))} />}
    </>
  )
}
