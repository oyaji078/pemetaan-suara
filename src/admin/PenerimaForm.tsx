import { useEffect, useMemo, useRef, useState, type FormEvent } from "react"
import { Icon } from "../Icon"
import { api } from "../api"
import { loadSls, useDesaIndex, type Desa } from "../data"
import { parseNik } from "../../shared/nik.ts"
import type { Prefill } from "../../shared/ktp.ts"
import { JENIS_LABEL, JENJANG, KONDISI, KONDISI_LABEL, SOSMED_LABEL, STATUS, STATUS_LABEL, normalizeHp, normalizeKk, normalizeSosmed, type Jenis, type Penerima, type PenerimaInput, type SosmedKind } from "../../shared/penerima.ts"
import { can, inScope, type User } from "../store"
import { unique, waktuRelatif } from "./shared"
import BerkasPanel, { kompres, unggah } from "./berkas"

type Props = { user: User; jenis: Jenis; id: string | null; prefill?: Prefill; onOpen: (id: string) => void; onDone: (message?: string) => void; onSimpan?: (id: string) => Promise<void> }
const SOSMED: SosmedKind[] = ["instagram", "facebook", "tiktok"]
const CONF_LABEL = { ok: "✓ terbaca", low: "periksa", none: "isi manual" } as const

export default function PenerimaForm({ user, jenis, id, prefill, onOpen, onDone, onSimpan }: Props) {
  const all = useDesaIndex()
  const [initial, setInitial] = useState<Penerima | null | undefined>(id ? undefined : null)
  const [failed, setFailed] = useState<string | null>(null)

  useEffect(() => {
    if (!id) return setInitial(null)
    setInitial(undefined)
    setFailed(null)
    api<Penerima>("GET", `/api/penerima/${id}`).then(({ data }) => (data.error ? setFailed(data.error) : setInitial(data)))
  }, [id])

  if (failed)
    return (
      <>
        <button className="ad-back" onClick={() => onDone()}>
          <Icon name="chevron" size={16} /> Kembali
        </button>
        <p className="ad-error" role="alert">{failed}</p>
      </>
    )
  if (all === undefined || initial === undefined) return <p className="ad-muted">Memuat…</p>
  if (all === null) return <p className="ad-error">Daftar desa gagal dimuat. Muat ulang halaman.</p>
  return <Form key={id ?? "baru"} user={user} jenis={initial?.jenis ?? jenis} all={all} initial={initial} prefill={prefill} onOpen={onOpen} onDone={onDone} onSimpan={onSimpan} />
}

type FormProps = { user: User; jenis: Jenis; all: Desa[]; initial: Penerima | null; prefill?: Prefill; onOpen: (id: string) => void; onDone: (message?: string) => void; onSimpan?: (id: string) => Promise<void> }

function Form({ user, jenis, all, initial, prefill, onOpen, onDone, onSimpan }: FormProps) {
  const pf = initial ? undefined : prefill // hasil scan hanya untuk data baru
  const [v, setV] = useState({
    nik: initial?.nik ?? pf?.values.nik ?? "", nama: initial?.nama ?? pf?.values.nama ?? "", alamat: initial?.alamat ?? pf?.values.alamat ?? "",
    rt: initial?.rt ?? pf?.values.rt ?? "", rw: initial?.rw ?? pf?.values.rw ?? "",
    sekolah: initial?.sekolah ?? "", jenjang: initial?.jenjang ?? "", kelas: initial?.kelas ?? "", program: initial?.program ?? "",
    tahun: initial?.tahun ? String(initial.tahun) : "", status: initial?.status ?? "aktif", hp: initial?.hp ?? "", wali: initial?.wali ?? "",
    kk: "",
    tempat: initial?.tempat ?? "", dusun: initial?.dusun ?? "", email: initial?.email ?? "", nisn: initial?.nisn ?? "", jurusan: initial?.jurusan ?? "",
    nominal: initial?.nominal != null ? String(initial.nominal) : "", mulai: initial?.mulai ?? "", selesai: initial?.selesai ?? "", alasan: initial?.alasan ?? "",
    hubungan: initial?.hubungan ?? "", hpWali: initial?.hpWali ?? "", kerjaWali: initial?.kerjaWali ?? "",
    lat: initial?.lat != null ? String(initial.lat) : "", lng: initial?.lng != null ? String(initial.lng) : "",
    catatan: initial?.catatan ?? "", instagram: initial?.sosmed.instagram ?? "", facebook: initial?.sosmed.facebook ?? "", tiktok: initial?.sosmed.tiktok ?? "",
  })
  const [kab, setKab] = useState(initial?.kab ?? pf?.kab ?? "")
  const [kec, setKec] = useState(initial?.kec ?? pf?.kec ?? "")
  const [desa, setDesa] = useState(initial?.desa ?? pf?.desa ?? "")
  const [sls, setSls] = useState(initial?.sls ?? "")
  const [daftarSls, setDaftarSls] = useState<{ code: string; name: string }[]>([])
  useEffect(() => {
    setDaftarSls([])
    if (!desa) return
    let batal = false
    loadSls(desa).then((d) => !batal && setDaftarSls(d))
    return () => void (batal = true)
  }, [desa])
  const [dirty, setDirty] = useState<string[]>([]) // kolom yang sudah disentuh petugas: lencana keyakinannya dilepas
  const touch = (k: string) => setDirty((d) => (d.includes(k) ? d : [...d, k]))
  const [tab, setTab] = useState<"identitas" | "alamat" | "sekolah" | "kontak" | "berkas" | "riwayat">("identitas")
  const [stage, setStage] = useState<{ profil?: File; ktp?: File }>({})
  const [unggahMsg, setUnggahMsg] = useState<string | null>(null)
  const pratinjau = useMemo(() => ({ profil: stage.profil && URL.createObjectURL(stage.profil), ktp: stage.ktp && URL.createObjectURL(stage.ktp) }), [stage])
  useEffect(() => () => Object.values(pratinjau).forEach((u) => u && URL.revokeObjectURL(u)), [pratinjau])
  const [kondisi, setKondisi] = useState<string[]>(initial?.kondisi ?? [])
  const [setuju, setSetuju] = useState(initial?.setujuPublik ?? false)
  const [setujuProfil, setSetujuProfil] = useState(initial?.setujuProfil ?? false)
  const [setujuData, setSetujuData] = useState(!!initial?.setujuData)
  const [mirip, setMirip] = useState<{ id?: string } | null>(null)
  const [programs, setPrograms] = useState<{ id: string; nama: string; tahun: number | null; nominal: number | null }[]>([])
  const [sekolahSaran, setSekolahSaran] = useState<string[]>([])
  const [riwayat, setRiwayat] = useState<{ ts: string; oleh: string; kolom: string; lama: string; baru: string }[] | null>(null)
  useEffect(() => {
    if (tab === "riwayat" && initial && !riwayat) api<{ rows: NonNullable<typeof riwayat> }>("GET", `/api/penerima/${initial.id}/riwayat`).then(({ data }) => setRiwayat(data.rows ?? []))
  }, [tab])
  const [kkMsg, setKkMsg] = useState<string | null>(null)
  const [dup, setDup] = useState<{ id?: string; nama?: string } | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const touched = useRef(!!initial || !!pf?.kec) // wilayah sudah ada/dipilih: jangan ditimpa lagi oleh NIK

  const bind = (k: keyof typeof v) => ({ value: v[k], onChange: (e: { target: { value: string } }) => (setV({ ...v, [k]: e.target.value }), touch(k)) })
  const badge = (c: keyof Prefill["conf"], fields: string[]) =>
    pf && !fields.some((f) => dirty.includes(f)) ? <span className={`ad-conf ad-conf-${pf.conf[c]}`}>{CONF_LABEL[pf.conf[c]]}</span> : null

  useEffect(() => {
    if (jenis === "beasiswa") api<{ rows: typeof programs }>("GET", "/api/program").then(({ data }) => setPrograms((data.rows ?? []).filter((r: any) => r.aktif)))
  }, [jenis])
  useEffect(() => {
    if (jenis !== "beasiswa") return
    const t = setTimeout(() => api<{ rows: string[] }>("GET", `/api/sekolah?q=${encodeURIComponent(v.sekolah)}`).then(({ data }) => setSekolahSaran(data.rows ?? [])), 250)
    return () => clearTimeout(t)
  }, [v.sekolah, jenis])
  const pilihProgram = (nama: string) => {
    const g = programs.find((x) => x.nama === nama)
    setV((x) => ({ ...x, program: nama, ...(g && !x.tahun && g.tahun ? { tahun: String(g.tahun) } : {}), ...(g && !x.nominal && g.nominal != null ? { nominal: String(g.nominal) } : {}) }))
    touch("program")
  }
  const lokasiSaya = () =>
    navigator.geolocation?.getCurrentPosition(
      (p) => (setV((x) => ({ ...x, lat: p.coords.latitude.toFixed(6), lng: p.coords.longitude.toFixed(6) })), touch("geo")),
      () => setError("Lokasi tidak bisa diambil. Izinkan akses lokasi atau isi koordinat manual."),
      { enableHighAccuracy: true, timeout: 15000 },
    )
  // Hasil scan: langsung fokus ke kolom pertama yang perlu diperiksa.
  useEffect(() => {
    if (pf) document.querySelector(".ad-conf-low, .ad-conf-none")?.closest("label")?.querySelector<HTMLElement>("input,select")?.focus()
  }, [])

  // Ubah data: NIK tampil tersamar. Hanya setelah "Tampilkan NIK" (tercatat di log) NIK utuh bisa dilihat/diganti; tanpa itu NIK lama tetap dipakai server.
  const [nikTerbuka, setNikTerbuka] = useState(!initial)
  const [nikAsli, setNikAsli] = useState("")
  const [nikMsg, setNikMsg] = useState<string | null>(null)
  const masked = !!initial && !nikTerbuka
  const nikNow = useRef(v.nik)
  nikNow.current = v.nik
  const bukaNik = async () => {
    if (!initial) return
    setNikMsg(null)
    const { data } = await api<{ nik?: string }>("POST", `/api/penerima/${initial.id}/nik`, {})
    if (data.error || !data.nik) return setNikMsg(data.error ?? "NIK gagal dibuka.")
    setNikAsli(data.nik)
    setV((x) => ({ ...x, nik: data.nik! }))
    setNikTerbuka(true)
  }
  // Kembali tersamar setelah 30 detik bila tidak diubah.
  useEffect(() => {
    if (!initial || !nikTerbuka || !nikAsli) return
    const t = setTimeout(() => {
      if (nikNow.current !== nikAsli) return // sudah diubah petugas: jangan dibuang
      setNikTerbuka(false)
      setV((x) => ({ ...x, nik: initial.nik }))
    }, 30_000)
    return () => clearTimeout(t)
  }, [nikTerbuka, nikAsli])

  const nikClean = masked ? "" : v.nik.replace(/[\s.-]/g, "") // NIK tempelan sering memuat titik/strip
  const info = useMemo(() => (nikClean.length === 16 ? parseNik(nikClean) : null), [nikClean])
  // Pilihan wilayah dibatasi cakupan akun; centang "di luar wilayah saya" membuka seluruh NTB (data tetap masuk, tampil oranye bagi Anda).
  const [luarWilayah, setLuarWilayah] = useState(!!initial && !inScope(user, initial.desa))
  const pool = useMemo(() => (luarWilayah ? all : all.filter((d) => inScope(user, d.code))), [all, luarWilayah, user])
  const kabs = useMemo(() => unique(pool, "kab"), [pool])
  const kecAll = useMemo(() => new Map(unique(all, "kec").map((k) => [k.code, k.label])), [all])
  const kabName = (c: string | null) => unique(all, "kab").find((k) => k.code === c)?.label
  const kecs = useMemo(() => unique(pool.filter((d) => d.kab === kab), "kec"), [pool, kab])
  const desas = useMemo(() => pool.filter((d) => d.kec === kec), [pool, kec])
  // Hanya satu pilihan: langsung terpilih (data baru).
  useEffect(() => {
    if (initial) return
    if (!kab && kabs.length === 1) setKab(kabs[0].code)
    else if (kab && !kec && kecs.length === 1) setKec(kecs[0].code)
    else if (kec && !desa && desas.length === 1) setDesa(desas[0].code)
  }, [kabs, kecs, desas, kab, kec, desa])

  // NIK memberi kabupaten + kecamatan; desa tetap dari alamat KTP.
  useEffect(() => {
    if (touched.current || !info?.ok || !info.kec || !info.kab) return
    if (!all.some((d) => d.kab === info.kab && inScope(user, d.code))) setLuarWilayah(true) // NIK dari luar cakupan akun
    setKab(info.kab)
    setKec(info.kec)
    setDesa("")
  }, [info])

  // Banner duplikat saat NIK lengkap (kecuali NIK milik data yang sedang diubah).
  useEffect(() => {
    setDup(null)
    if (!info?.ok || nikClean === initial?.nik) return
    const t = setTimeout(async () => {
      const { data } = await api<{ ada?: boolean; id?: string; nama?: string }>("GET", `/api/penerima/cek-nik?nik=${nikClean}&jenis=${jenis}`)
      if (data.ada) setDup({ id: data.id, nama: data.nama })
    }, 350)
    return () => clearTimeout(t)
  }, [nikClean, info])

  const pick = (fn: () => void, key = "wilayah") => (touched.current = true, touch(key), fn())
  const hp = normalizeHp(v.hp)
  const social = Object.fromEntries(SOSMED.map((k) => [k, normalizeSosmed(k, v[k])])) as Record<SosmedKind, ReturnType<typeof normalizeSosmed>>
  const outside = desa !== "" && !inScope(user, desa)

  const bukaKk = async () => {
    if (!initial) return
    setKkMsg(null)
    const { data } = await api<{ kk?: string }>("POST", `/api/penerima/${initial.id}/kk`, {})
    setKkMsg(data.error ?? `No. KK: ${data.kk} (tersamar lagi saat Anda meninggalkan halaman ini)`)
  }
  const kkCek = v.kk ? normalizeKk(v.kk) : null

  const submit = async (e: FormEvent, abaikanMirip = false) => {
    e.preventDefault()
    setError(null)
    setMirip(null)
    if (kkCek && "error" in kkCek) return setError(kkCek.error)
    if (!masked) {
      if (!info) return setError("Isi NIK 16 digit.")
      if (!info.ok) return setError(info.error)
    }
    setBusy(true)
    // Tanpa `nik` (NIK belum dibuka) server memakai NIK lama.
    const body: Omit<PenerimaInput, "nik"> & { nik?: string } = {
      ...(masked ? {} : { nik: nikClean }), nama: v.nama, alamat: v.alamat, rt: v.rt, rw: v.rw, desa, sls: sls.startsWith(desa) ? sls : "", sekolah: v.sekolah, jenjang: v.jenjang, kelas: v.kelas,
      program: v.program, tahun: v.tahun.trim() ? Number(v.tahun) : null, status: v.status as PenerimaInput["status"], hp: v.hp, wali: v.wali,
      catatan: v.catatan, sosmed: { instagram: v.instagram, facebook: v.facebook, tiktok: v.tiktok },
      ...(v.kk.trim() ? { kk: v.kk } : {}),
      // email tersamar/kosong bagi peran tanpa hak lihat: jangan kirim balik agar tidak menghapus yang tersimpan
      tempat: v.tempat, dusun: v.dusun, nisn: v.nisn, jurusan: v.jurusan, email: v.email, setujuPublik: setuju, setujuProfil: setuju && setujuProfil, setujuData,
      nominal: v.nominal.trim() ? Number(v.nominal) : null, mulai: v.mulai, selesai: v.selesai, alasan: v.alasan, hubungan: v.hubungan, hpWali: v.hpWali, kerjaWali: v.kerjaWali,
      kondisi: kondisi as PenerimaInput["kondisi"], lat: v.lat.trim() ? Number(v.lat) : null, lng: v.lng.trim() ? Number(v.lng) : null,
      ...(abaikanMirip ? { abaikanMirip: true } : {}),
      ...(initial ? {} : { jenis, sumber: pf ? ("scan" as const) : ("manual" as const) }),
    }
    const { data } = await api<{ id?: string; pending?: boolean; mirip?: boolean }>(initial ? "PUT" : "POST", initial ? `/api/penerima/${initial.id}` : "/api/penerima", body)
    const gagalUnggah: string[] = [] // dibawa ke pesan akhir: formulir ditutup setelah simpan
    if (!data.error && jenis === "beasiswa" && !initial && data.id && (stage.profil || stage.ktp)) {
      for (const j of ["profil", "ktp"] as const) {
        if (!stage[j]) continue
        setUnggahMsg(`Mengunggah ${j === "profil" ? "foto profil" : "foto KTP"}…`)
        try {
          const r = await unggah(data.id, j, await kompres(stage[j]!, j), stage[j]!.name)
          if (r.error) gagalUnggah.push(`${j === "profil" ? "Foto profil" : "Foto KTP"} gagal diunggah: ${r.error}`)
        } catch (e) {
          gagalUnggah.push(`${j === "profil" ? "Foto profil" : "Foto KTP"} gagal diproses: ${e instanceof Error ? e.message : ""}`)
        }
      }
      setUnggahMsg(null)
    }
    setBusy(false)
    if (data.error) {
      setError(data.error)
      if (data.mirip) setMirip({ id: data.id })
      else if (data.id) setDup({ id: data.id })
      return
    }
    if (!initial && data.id) await onSimpan?.(data.id)
    const pesan = data.pending
      ? "Tersimpan di wilayah sesuai alamat KTP. Karena di luar wilayah Anda, data tampil ORANYE di daftar Anda (hanya baca) dan tidak dihitung sebagai pekerjaan Anda; akun wilayah itu melihatnya biru."
      : "Data tersimpan."
    onDone(gagalUnggah.length ? `${pesan} PERHATIAN: ${gagalUnggah.join(" ")} Tambahkan lagi lewat menu Ubah.` : pesan)
  }

  const linkNote = (k: SosmedKind) => {
    const r = social[k]
    return "error" in r ? <small className="ad-field-error">{r.error}</small> : r.url ? <small className="ad-muted">{r.url}</small> : null
  }

  const urut: (typeof tab)[] = ["identitas", "alamat", ...(jenis === "beasiswa" ? (["sekolah"] as const) : []), "kontak", ...(jenis === "beasiswa" ? (["berkas"] as const) : []), ...(initial ? (["riwayat"] as const) : [])]
  return (
    <form className="ad-form ad-pen-form" onSubmit={submit} noValidate>
      <button type="button" className="ad-back" onClick={() => onDone()}>
        <Icon name="chevron" size={16} /> Kembali
      </button>
      <div className={`ad-cv-head ${jenis !== "beasiswa" ? "ad-cv-head-simple" : ""}`}>
        {jenis === "beasiswa" && <label className="ad-cv-photo" title={initial ? "Kelola foto di tab Foto & berkas" : "Klik untuk memilih foto profil"} onClick={initial ? () => setTab("berkas") : undefined}>
          {stage.profil ? <img src={pratinjau.profil} alt="Pratinjau foto profil" /> : initial?.foto ? <img src={`/api/berkas/${initial.foto}`} alt="Foto profil" /> : <><Icon name="camera" size={25} /><span>Tambah foto</span></>}
          {!initial && <input type="file" accept="image/*" hidden onChange={(e) => (e.target.files?.[0] && setStage({ ...stage, profil: e.target.files[0] }), (e.target.value = ""))} />}
        </label>}
        <div className="ad-cv-identity">
            <span className="ad-eyebrow">{jenis === "beasiswa" ? "PROFIL DATA TERPADU" : "DATA RELAWAN"}</span>
          <h1 className="ad-title">{initial ? `Ubah ${initial.nama}` : `Tambah ${JENIS_LABEL[jenis].toLowerCase()}`}</h1>
          <p>{v.nama || "Nama lengkap"} <i /> {info?.ok ? `${info.jk === "L" ? "Laki-laki" : "Perempuan"}, ${info.usia} tahun` : "Identitas akan dikenali dari NIK"}</p>
          {info?.ok && <div className="ad-cv-tags"><span>{kabName(info.kab ?? "") || "Di luar NTB"}</span>{info.kec && <span>Kec. {kecAll.get(info.kec)}</span>}<span>{info.lahir.split("-").reverse().join("-")}</span></div>}
        </div>
      </div>
      {initial && (
        <p className={initial.lengkap === 100 ? "ad-info" : "ad-muted"}>
          Kelengkapan {initial.lengkap}%{initial.kurang.length > 0 && ` · belum diisi: ${initial.kurang.join(", ")}`}
        </p>
      )}
      {pf && (
        <>
          <p className="ad-info">
            Hasil baca foto KTP. Periksa isian bertanda <b>periksa</b> atau <b>isi manual</b> sebelum menyimpan.
          </p>
          {pf.notes.map((n) => (
            <p className="ad-warn" key={n}>{n}</p>
          ))}
        </>
      )}

      <div className="ad-formshell">
        <div className="ad-formtabs" role="tablist" aria-label="Bagian formulir">
          {([["identitas", "Identitas"], ["alamat", "Alamat & lokasi"], ...(jenis === "beasiswa" ? [["sekolah", "Sekolah & beasiswa"]] : []), ["kontak", jenis === "beasiswa" ? "Kontak & keluarga" : "Kontak"], ...(jenis === "beasiswa" ? [["berkas", "Foto & berkas"]] : []), ...(initial ? [["riwayat", "Riwayat"]] : [])] as [typeof tab, string][]).map(([k, label]) => (
            <button key={k} type="button" role="tab" aria-selected={tab === k} onClick={() => setTab(k)}>{label}</button>
          ))}
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 14, minWidth: 0 }}>
      {tab === "identitas" && (
      <section className="ad-formpane">
        <h2>Identitas</h2>
        <div className="ad-formgrid">
          <label>
            NIK (16 digit) {badge("nik", ["nik"])}
            {masked ? (
              <input value={initial!.nik} readOnly aria-readonly className="mono" />
            ) : (
              <input {...bind("nik")} inputMode="numeric" autoComplete="off" placeholder="Ketik atau tempel NIK" aria-invalid={info?.ok === false} />
            )}
          </label>
          {masked && can(user, "nik.buka") && (
            <div className="ad-nikbuka">
              <button type="button" className="ad-secondary" onClick={bukaNik}>Tampilkan NIK</button>
              <small className="ad-muted">Pembukaan NIK dicatat di log: siapa dan kapan. NIK tersamar lagi setelah 30 detik.</small>
            </div>
          )}
          {nikMsg && <small className="ad-field-error" role="alert">{nikMsg}</small>}
          {nikClean.length > 0 && nikClean.length < 16 && /^\d+$/.test(nikClean) && <small className="ad-muted">{nikClean.length}/16 digit</small>}
          {nikClean.length > 0 && !/^\d+$/.test(nikClean) && <small className="ad-field-error">NIK hanya berisi angka.</small>}
          {nikClean.length > 16 && <small className="ad-field-error">NIK lebih dari 16 digit.</small>}
          {info?.ok === false && <small className="ad-field-error">{info.error}</small>}
          {info?.ok && (
            <p className="ad-info">
              {info.jk === "L" ? "Laki-laki" : "Perempuan"} · lahir {info.lahir.split("-").reverse().join("-")} · {info.usia} tahun
              {info.kab && ` · ${kabName(info.kab)}`}
              {info.kec && `, Kec. ${kecAll.get(info.kec)}`}
            </p>
          )}
          {info?.ok && info.warnings.map((w) => (
            <p className="ad-warn" key={w}>{w}</p>
          ))}
          {dup && (
            <p className="ad-warn" role="alert">
              {dup.id ? `NIK ini sudah terdata atas nama ${dup.nama ?? "penerima lain"}.` : "NIK ini sudah terdata di wilayah lain."}{" "}
              {dup.id && (
                <button type="button" className="ad-linkbtn" onClick={() => onOpen(dup.id!)}>
                  Buka data itu
                </button>
              )}
            </p>
          )}
          <label>
            Nama lengkap {badge("nama", ["nama"])}
            <input {...bind("nama")} autoComplete="off" />
          </label>
          <label>
            Tempat lahir
            <input {...bind("tempat")} autoComplete="off" />
          </label>
          <label>
            Nomor KK (16 digit)
            <input {...bind("kk")} inputMode="numeric" autoComplete="off" placeholder={initial?.kk ? `${initial.kk} · ketik untuk mengganti` : "Opsional, disimpan terenkripsi"} />
          </label>
          {kkCek && "error" in kkCek && <small className="ad-field-error">{kkCek.error}</small>}
          {initial?.kk && can(user, "nik.buka") && (
            <div className="ad-nikbuka">
              <button type="button" className="ad-secondary" onClick={bukaKk}>Tampilkan No. KK</button>
              {kkMsg && <small className="ad-muted" role="status">{kkMsg}</small>}
            </div>
          )}
          {jenis === "pendukung" && (
            <label className="ad-consent full">
              <input type="checkbox" checked={setujuData} onChange={(e) => setSetujuData(e.target.checked)} />
              Yang bersangkutan setuju datanya disimpan{initial?.setujuData ? ` (dicatat ${initial.setujuData.slice(0, 10).split("-").reverse().join("-")})` : ""}
            </label>
          )}
        </div>
      </section>
      )}

      {tab === "alamat" && (
      <section className="ad-formpane">
        <h2>Alamat &amp; wilayah</h2>
        <div className="ad-formgrid">
          <label>
            Alamat (sesuai KTP) {badge("alamat", ["alamat"])}
            <input {...bind("alamat")} autoComplete="off" />
          </label>
          <div className="ad-grid2">
            <label>
              RT {badge("rt", ["rt", "rw"])}
              <input {...bind("rt")} inputMode="numeric" maxLength={3} />
            </label>
            <label>
              RW
              <input {...bind("rw")} inputMode="numeric" maxLength={3} />
            </label>
          </div>
          <label>
            Dusun / lingkungan
            <input {...bind("dusun")} autoComplete="off" />
          </label>
          <label className="ad-consent full">
            <input type="checkbox" checked={luarWilayah} onChange={(e) => (setLuarWilayah(e.target.checked), !e.target.checked && !all.some((d) => d.code === desa && inScope(user, d.code)) && (setKab(""), setKec(""), setDesa("")))} />
            Alamat KTP orang ini di luar wilayah saya ({unique(all.filter((d) => inScope(user, d.code)), "kab").map((k) => k.label).join(", ") || "-"})
          </label>
          <label>
            Kabupaten/kota
            <select value={kab} onChange={(e) => pick(() => (setKab(e.target.value), setKec(""), setDesa("")))}>
              <option value="">Pilih kabupaten/kota</option>
              {kabs.map((k) => (
                <option key={k.code} value={k.code}>{k.label}</option>
              ))}
            </select>
          </label>
          <label>
            Kecamatan {badge("wilayah", ["wilayah"])}
            <select value={kec} disabled={!kab} onChange={(e) => pick(() => (setKec(e.target.value), setDesa("")))}>
              <option value="">{kab ? "Pilih kecamatan" : "Pilih kabupaten/kota dulu"}</option>
              {kecs.map((k) => (
                <option key={k.code} value={k.code}>{k.label}</option>
              ))}
            </select>
          </label>
          <label>
            Desa/kelurahan {badge("desa", ["desa"])}
            <select value={desa} disabled={!kec} onChange={(e) => pick(() => setDesa(e.target.value), "desa")}>
              <option value="">{kec ? "Pilih desa/kelurahan" : "Pilih kecamatan dulu"}</option>
              {desas.map((d) => (
                <option key={d.code} value={d.code}>{d.name}</option>
              ))}
            </select>
          </label>
          <label>
            SLS / RT-dusun (opsional)
            <select value={sls.startsWith(desa) ? sls : ""} disabled={!desa} onChange={(e) => pick(() => setSls(e.target.value), "sls")}>
              <option value="">{desa ? (daftarSls.length ? "Tidak dipilih" : "Data SLS desa ini belum tersedia") : "Pilih desa/kelurahan dulu"}</option>
              {/* kode dari peta lama tetap bisa dipertahankan */}
              {sls && sls.startsWith(desa) && !daftarSls.some((s) => s.code === sls) && <option value={sls}>{sls}</option>}
              {daftarSls.map((s) => (
                <option key={s.code} value={s.code}>{s.name}</option>
              ))}
            </select>
          </label>
          {info?.ok && info.kec && kec && kec !== info.kec && (
            <p className="ad-warn">
              Kecamatan di NIK ({kecAll.get(info.kec)}) berbeda dari alamat ({kecAll.get(kec)}). Yang dipakai adalah alamat KTP, karena NIK mencatat tempat NIK pertama terbit.
            </p>
          )}
          {outside && (
            <p className="ad-warn">
              Desa ini di luar wilayah Anda. Data tetap disimpan di wilayah yang sesuai KTP. Di daftar Anda ia tampil oranye (hanya baca) dan tidak dihitung sebagai pekerjaan Anda; di akun wilayah itu ia tampil biru.
            </p>
          )}
        </div>
      </section>
      )}

      {jenis === "beasiswa" && tab === "sekolah" && (
      <section className="ad-formpane">
        <h2>Sekolah &amp; beasiswa</h2>
        <div className="ad-formgrid">
          <label>
            Nama sekolah / kampus
            <input {...bind("sekolah")} autoComplete="off" list="saran-sekolah" />
            <datalist id="saran-sekolah">{sekolahSaran.map((n) => <option key={n} value={n} />)}</datalist>
          </label>

          <div className="ad-grid2">
            <label>
              Jenjang
              <select {...bind("jenjang")}>
                <option value="">Pilih</option>
                {JENJANG.map((j) => (
                  <option key={j}>{j}</option>
                ))}
              </select>
            </label>
            <label>
              Kelas
              <input {...bind("kelas")} placeholder="mis. XI IPA 2" />
            </label>
          </div>
          <label>
            Program beasiswa
            <input value={v.program} onChange={(e) => pilihProgram(e.target.value)} list="saran-program" autoComplete="off" />
            <datalist id="saran-program">{programs.map((g) => <option key={g.id} value={g.nama} />)}</datalist>
          </label>
          <div className="ad-grid2">
            <label>
              NISN / NIM
              <input {...bind("nisn")} autoComplete="off" />
            </label>
            <label>
              Jurusan
              <input {...bind("jurusan")} autoComplete="off" />
            </label>
          </div>
          <div className="ad-grid2">
            <label>
              Tahun
              <input {...bind("tahun")} inputMode="numeric" maxLength={4} placeholder="2026" />
            </label>
            <label>
              Status
              <select {...bind("status")}>
                {STATUS.map((s) => (
                  <option key={s} value={s}>{STATUS_LABEL[s]}</option>
                ))}
              </select>
            </label>
          </div>
          {v.status !== "aktif" && (
            <label>
              Alasan {STATUS_LABEL[v.status as keyof typeof STATUS_LABEL]?.toLowerCase()}
              <input {...bind("alasan")} autoComplete="off" />
            </label>
          )}
          <label>
            Nominal per periode (Rp)
            <input {...bind("nominal")} inputMode="numeric" placeholder="mis. 1500000" />
          </label>
          <div className="ad-grid2">
            <label>
              Periode mulai
              <input type="date" {...bind("mulai")} />
            </label>
            <label>
              Periode selesai
              <input type="date" {...bind("selesai")} />
            </label>
          </div>
          <label className="ad-consent full">
            <input type="checkbox" checked={setuju} onChange={(e) => (setSetuju(e.target.checked), e.target.checked || setSetujuProfil(false))} />
            Nama dan sekolahnya boleh tampil di halaman beasiswa publik (sudah disetujui yang bersangkutan, atau orang tua/wali bila masih anak)
          </label>
          <label className="ad-consent full">
            <input type="checkbox" checked={setujuProfil} disabled={!setuju} onChange={(e) => setSetujuProfil(e.target.checked)} />
            Foto dan rincian beasiswanya (kelas, jurusan, status, periode, nominal) juga boleh tampil di sana. Persetujuan tersendiri: centang hanya bila memang sudah ditanyakan
          </label>
        </div>
      </section>
      )}

      {tab === "alamat" && (
      <section className="ad-formpane">
        <h2>Lokasi rumah (opsional)</h2>
        <div className="ad-formgrid">
          <div className="ad-grid2">
            <label>
              Lintang
              <input {...bind("lat")} inputMode="decimal" placeholder="-8.65" />
            </label>
            <label>
              Bujur
              <input {...bind("lng")} inputMode="decimal" placeholder="116.53" />
            </label>
          </div>
          <button type="button" className="ad-secondary" onClick={lokasiSaya}>Pakai lokasi saya sekarang</button>
          <small className="ad-muted">Isi saat berada di rumahnya. Hanya untuk kunjungan; tidak ditampilkan di peta publik.</small>
        </div>
      </section>
      )}

      {tab === "kontak" && (
      <section className="ad-formpane">
        <h2>Kontak, keluarga &amp; sosial media</h2>
        <div className="ad-formgrid">
          <label>
            Nomor HP / WhatsApp
            <input {...bind("hp")} inputMode="tel" placeholder="081234567890" />
          </label>
          {"error" in hp && <small className="ad-field-error">{hp.error}</small>}
          {jenis === "beasiswa" && (
            <>
              <label>
                Nama wali / orang tua
                <input {...bind("wali")} />
              </label>
              <div className="ad-grid2">
                <label>
                  Hubungan wali
                  <input {...bind("hubungan")} placeholder="mis. Ibu" />
                </label>
                <label>
                  HP wali
                  <input {...bind("hpWali")} inputMode="tel" />
                </label>
              </div>
              <label>
                Pekerjaan wali
                <input {...bind("kerjaWali")} />
              </label>
              <fieldset className="ad-chips">
                <legend>Kondisi keluarga</legend>
                {KONDISI.map((k) => (
                  <button type="button" key={k} className={kondisi.includes(k) ? "on" : ""} aria-pressed={kondisi.includes(k)} onClick={() => setKondisi(kondisi.includes(k) ? kondisi.filter((x) => x !== k) : [...kondisi, k])}>
                    {KONDISI_LABEL[k]}
                  </button>
                ))}
              </fieldset>
            </>
          )}
          <label>
            Email
            <input {...bind("email")} type="email" autoComplete="off" />
          </label>
          {SOSMED.map((k) => (
            <label key={k}>
              {SOSMED_LABEL[k]}
              <input {...bind(k)} autoCapitalize="none" placeholder="@akun atau tautan profil" />
              {linkNote(k)}
            </label>
          ))}
          <label>
            Catatan
            <textarea {...bind("catatan")} rows={3} />
          </label>
        </div>
      </section>
      )}

      {jenis === "beasiswa" && tab === "berkas" && (
        <section className="ad-formpane">
          <h2>Foto &amp; berkas</h2>
          {initial ? (
            <BerkasPanel id={initial.id} boleh={!initial.luar && can(user, "tulis")} sensitif={can(user, "berkas.sensitif") && (user.role !== "koor_desa" || initial.oleh === user.nama)} />
          ) : (
            <>
              <p className="ad-muted">Pilih foto sekarang; diunggah otomatis setelah data disimpan. Foto KTP disimpan terenkripsi. Dokumen lain bisa ditambahkan setelah data tersimpan.</p>
              <div className="ad-slots">
                {(["profil", "ktp"] as const).map((j) => (
                  <div className="ad-slot" key={j}>
                    <h3>{j === "profil" ? "Foto profil" : "Foto KTP"}</h3>
                    {stage[j] ? (
                      <div className="ad-slot-have">
                        <img src={pratinjau[j]} alt="" />
                        <div className="ad-file-meta"><strong>{stage[j]!.name}</strong><span>{Math.round(stage[j]!.size / 1000)} KB</span></div>
                        <button type="button" className="ad-danger ad-sm" onClick={() => setStage({ ...stage, [j]: undefined })}>Buang</button>
                      </div>
                    ) : (
                      <label className="ad-drop ad-drop-sm">
                        <Icon name="image" size={26} />
                        <strong>Tarik foto ke sini atau klik</strong>
                        <input type="file" accept="image/*" hidden onChange={(e) => (e.target.files?.[0] && setStage({ ...stage, [j]: e.target.files[0] }), (e.target.value = ""))} />
                      </label>
                    )}
                  </div>
                ))}
              </div>
            </>
          )}
        </section>
      )}

      {initial && tab === "riwayat" && (
        <section className="ad-formpane">
          <h2>Riwayat perubahan</h2>
          {!riwayat ? <p className="ad-muted">Memuat…</p> : riwayat.length === 0 ? <p className="ad-muted">Belum ada perubahan setelah data dibuat.</p> : (
            <div className="ad-tablewrap">
              <table className="ad-dt">
                <thead><tr><th scope="col">Kolom</th><th scope="col">Sebelum</th><th scope="col">Sesudah</th><th scope="col">Oleh</th><th scope="col">Waktu</th></tr></thead>
                <tbody>
                  {riwayat.map((r, i) => (
                    <tr key={i}><td>{r.kolom}</td><td>{r.lama || (r.baru ? "kosong" : "diubah")}</td><td>{r.baru || (r.lama ? "kosong" : "")}</td><td>{r.oleh}</td><td className="nowrap">{waktuRelatif(r.ts)}</td></tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

        </div>
      </div>

      <div className="ad-formbar">
        {/* Di dalam bar yang menempel: terlihat dari tab mana pun dan tidak tertutup bar itu sendiri. */}
        {error && !mirip && <p className="ad-error" role="alert">{error}</p>}
        {mirip && (
          <div className="ad-warn" role="alert">
            {error}{" "}
            {mirip.id && <button type="button" className="ad-linkbtn" onClick={() => onOpen(mirip.id!)}>Lihat data itu</button>}{" "}
            <button type="button" className="ad-linkbtn" onClick={(e) => submit(e as unknown as FormEvent, true)}>Bukan orang yang sama, tetap simpan</button>
          </div>
        )}
        <button className="ad-secondary" type="button" onClick={() => onDone()}>Batal</button>
        <span className="ad-grow" />
        <button className="ad-secondary" type="button" disabled={tab === "identitas"} onClick={() => setTab(urut[Math.max(0, urut.indexOf(tab) - 1)])}>Sebelumnya</button>
        <button className="ad-secondary" type="button" disabled={urut.indexOf(tab) >= urut.length - 1} onClick={() => setTab(urut[Math.min(urut.length - 1, urut.indexOf(tab) + 1)])}>Berikutnya</button>
        <button className="ad-primary" type="submit" disabled={busy}>{busy ? unggahMsg ?? "Menyimpan…" : initial ? "Simpan perubahan" : "Simpan data"}</button>
      </div>
    </form>
  )
}
