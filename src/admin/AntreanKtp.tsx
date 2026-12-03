// Unggah banyak foto KTP sekaligus; server membacanya di latar belakang. Aplikasi boleh ditutup setelah unggahan selesai.
import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { api } from "../api"
import { useDesaIndex } from "../data"
import { siapkanFoto } from "../ocr"
import { useStore, type User } from "../store"
import { buildPrefill, type KtpFields, type Prefill } from "../../shared/ktp.ts"
import { JENIS_LABEL, type Jenis } from "../../shared/penerima.ts"
import { maskNik } from "../../shared/nik.ts"
import { unggah } from "./berkas"
import PenerimaForm from "./PenerimaForm"
import { useKembaliMenutup, waktuRelatif } from "./shared"
import { Badge, useConfirm } from "./ui"

type Baris = { id: string; jenis: Jenis; nama: string; status: "antre" | "proses" | "siap" | "gagal"; galat: string; dibuat: string; hasil: { fields: KtpFields; ragu: [string, string] | null } | null }
type Daftar = { rows: Baris[]; menunggu: number; estimasiDetik: number }
const STATUS: Record<Baris["status"], [string, "green" | "blue" | "red" | undefined]> = { antre: ["Menunggu giliran", undefined], proses: ["Sedang dibaca", "blue"], siap: ["Siap diperiksa", "green"], gagal: ["Tidak terbaca", "red"] }
const lama = (detik: number) => (detik < 60 ? `${Math.max(1, detik)} detik` : `${Math.ceil(detik / 60)} menit`)
const isiBerkas = async (id: string) => {
  const r = await fetch(`/api/antrean-ktp/${id}/foto`)
  if (!r.ok) throw new Error("Foto tidak bisa diambil.")
  return r.blob()
}

export default function AntreanKtp({ user }: { user: User }) {
  const { fitur } = useStore()
  const desa = useDesaIndex()
  const [d, setD] = useState<Daftar | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [pesan, setPesan] = useState<string | null>(null)
  const [jenis, setJenis] = useState<Jenis>("pendukung")
  const [kirim, setKirim] = useState<{ ke: number; dari: number } | null>(null)
  const [buka, setBuka] = useState<{ baris: Baris; prefill: Prefill } | null>(null)
  const { tanya, dialog } = useConfirm()
  const masih = useRef(true)
  useKembaliMenutup(buka?.baris.id ?? "", () => setBuka(null))

  const muat = useCallback(async () => {
    const { data } = await api<Daftar>("GET", "/api/antrean-ktp")
    setError(data.error ?? null)
    if (!data.error) setD(data)
  }, [])
  useEffect(() => void muat(), [muat])
  useEffect(() => ((masih.current = true), () => void (masih.current = false)), [])
  useEffect(() => {
    if (!d?.menunggu) return
    const t = setInterval(muat, 3000)
    return () => clearInterval(t)
  }, [d?.menunggu, muat])
  // Menutup tab saat unggahan berjalan menghilangkan foto yang belum terkirim.
  useEffect(() => {
    if (!kirim) return
    const tahan = (e: BeforeUnloadEvent) => e.preventDefault()
    addEventListener("beforeunload", tahan)
    return () => removeEventListener("beforeunload", tahan)
  }, [kirim])

  const pilih = async (files: File[]) => {
    const gambar = files.filter((f) => f.type.startsWith("image/")).slice(0, 200)
    const gagal: string[] = []
    for (let i = 0; i < gambar.length && masih.current; i++) {
      setKirim({ ke: i + 1, dari: gambar.length })
      try {
        const { data } = await api("POST", "/api/antrean-ktp", { nama: gambar[i].name, jenis, ...(await siapkanFoto(gambar[i])) })
        if (data.error) gagal.push(`${gambar[i].name}: ${data.error}`)
      } catch (e) {
        gagal.push(`${gambar[i].name}: ${e instanceof Error ? e.message : "tidak bisa diproses"}`)
      }
      if (i % 5 === 4) muat()
    }
    setKirim(null)
    setPesan(gagal.length ? `Sebagian tidak terkirim. ${gagal.slice(0, 3).join("; ")}` : gambar.length ? `${gambar.length} foto terkirim. Anda boleh menutup aplikasi; pembacaan tetap berjalan.` : "Tidak ada berkas gambar yang dipilih.")
    muat()
  }

  const hasil = useMemo(
    () =>
      new Map(
        (d?.rows ?? []).flatMap((r) => {
          if (!r.hasil || !desa) return []
          const p = buildPrefill(r.hasil.fields, desa)
          if (r.hasil.ragu) {
            p.conf.nik = "low"
            p.notes.unshift(`Dua pembacaan memberi NIK berbeda (${r.hasil.ragu[0]} dan ${r.hasil.ragu[1]}). Cocokkan dengan KTP.`)
          }
          return [[r.id, p] as const]
        }),
      ),
    [d, desa],
  )
  const namaDesa = useMemo(() => new Map((desa ?? []).map((x) => [x.code, x.name])), [desa])

  const lihatFoto = async (id: string) => {
    try {
      const url = URL.createObjectURL(await isiBerkas(id))
      window.open(url, "_blank", "noopener")
      setTimeout(() => URL.revokeObjectURL(url), 60_000)
    } catch (e) {
      setError((e as Error).message)
    }
  }
  const buang = async (id: string) => {
    const { data } = await api("DELETE", `/api/antrean-ktp/${id}`)
    setError(data.error ?? null)
    muat()
  }

  if (buka)
    return (
      <>
        <p className="ad-info">
          Memeriksa {buka.baris.nama}. <button className="ad-linkbtn" onClick={() => lihatFoto(buka.baris.id)}>Lihat fotonya</button> untuk mencocokkan.
        </p>
        <PenerimaForm
          user={user}
          id={null}
          jenis={buka.baris.jenis}
          prefill={buka.prefill}
          onOpen={() => setPesan("NIK itu sudah terdata; cari namanya di daftar.")}
          onSimpan={async (id) => {
            // foto pindah menjadi berkas KTP milik data itu, lalu keluar dari antrean; bila gagal dilampirkan, tetap di antrean
            const r = await unggah(id, "ktp", await isiBerkas(buka.baris.id), buka.baris.nama).catch((e: Error) => ({ error: e.message }))
            if (!r.error) await api("DELETE", `/api/antrean-ktp/${buka.baris.id}`)
            else setError(`Data tersimpan, tetapi foto KTP gagal dilampirkan: ${r.error}`)
          }}
          onDone={(m) => {
            setBuka(null)
            if (m) setPesan(m)
            muat()
          }}
        />
      </>
    )

  const jumlah = (s: Baris["status"]) => d?.rows.filter((r) => r.status === s).length ?? 0
  return (
    <>
      <div className="ad-head">
        <div>
          <h1 className="ad-title">Antrean KTP</h1>
          <p className="ad-sub">Foto diunggah dulu, lalu dibaca server satu per satu. Hasil bacaan selalu diperiksa sebelum disimpan.</p>
        </div>
      </div>
      {error && <p className="ad-error" role="alert">{error}</p>}
      {pesan && <p className="ad-info" role="status">{pesan}</p>}
      {!fitur.antrean_ktp ? (
        <p className="ad-empty">Fitur Antrean KTP sedang dimatikan.</p>
      ) : (
        <section className="ad-card">
          <div className="ad-actions">
            <div className="ad-segment" role="group" aria-label="Foto-foto ini untuk data">
              {(["pendukung", "beasiswa"] as const).map((j) => (
                <button key={j} aria-pressed={jenis === j} onClick={() => setJenis(j)}>{JENIS_LABEL[j]}</button>
              ))}
            </div>
            <label className="ad-primary">
              {kirim ? `Mengunggah ${kirim.ke} dari ${kirim.dari}…` : "Pilih foto KTP (bisa banyak)"}
              <input type="file" accept="image/*" multiple hidden disabled={!!kirim} onChange={(e) => (pilih([...(e.target.files ?? [])]), (e.target.value = ""))} />
            </label>
          </div>
          {kirim && (
            <>
              <progress max={kirim.dari} value={kirim.ke} style={{ width: "100%" }} />
              <p className="ad-warn">Jangan tutup halaman ini sampai unggahan selesai.</p>
            </>
          )}
          <p className="ad-muted">Foto disimpan tersandi, hanya Anda yang bisa membukanya, dan dihapus otomatis setelah 30 hari.</p>
        </section>
      )}

      {d && d.rows.length > 0 && (
        <>
          <p role="status">
            {d.menunggu > 0 ? `${d.menunggu} foto menunggu dibaca, perkiraan selesai ${lama(d.estimasiDetik)} lagi. ` : "Semua foto sudah dibaca. "}
            {jumlah("siap")} siap diperiksa{jumlah("gagal") > 0 && `, ${jumlah("gagal")} tidak terbaca`}.
          </p>
          <div className="ad-tablewrap" style={{ overflowX: "auto" }}>
            <table className="ad-dt">
              <thead>
                <tr><th scope="col">Foto</th><th scope="col">Status</th><th scope="col">Terbaca</th><th scope="col">Desa</th><th scope="col">Aksi</th></tr>
              </thead>
              <tbody>
                {d.rows.map((r) => {
                  const p = hasil.get(r.id)
                  return (
                    <tr key={r.id}>
                      <td>{r.nama}<br /><small className="ad-muted">{JENIS_LABEL[r.jenis]}, {waktuRelatif(r.dibuat)}</small></td>
                      <td><Badge tone={STATUS[r.status][1]}>{STATUS[r.status][0]}</Badge></td>
                      <td>{p ? <>{p.values.nama || "Nama tidak terbaca"}<br /><small className="mono">{p.values.nik.length === 16 ? maskNik(p.values.nik) : "NIK tidak terbaca"}</small>{(p.conf.nik !== "ok" || p.conf.nama !== "ok") && <> <Badge tone="orange">Periksa teliti</Badge></>}</> : r.galat}</td>
                      <td>{p?.desa ? namaDesa.get(p.desa) : ""}</td>
                      <td>
                        <div className="ad-actions">
                          {p && <button className="ad-primary ad-sm" onClick={() => (setPesan(null), setBuka({ baris: r, prefill: p }))}>Periksa dan simpan</button>}
                          <button className="ad-secondary ad-sm" onClick={() => lihatFoto(r.id)}>Foto</button>
                          <button className="ad-danger ad-sm" onClick={() => tanya("Hapus foto ini?", `${r.nama} dikeluarkan dari antrean dan tidak bisa dikembalikan.`, "Hapus", () => buang(r.id), true)}>Hapus</button>
                        </div>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </>
      )}
      {d && d.rows.length === 0 && fitur.antrean_ktp && <p className="ad-empty">Antrean kosong.</p>}
      {dialog}
    </>
  )
}
