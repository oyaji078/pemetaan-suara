import { useEffect, useMemo, useState, type FormEvent } from "react"
import { CircleMarker, MapContainer, TileLayer, useMap, useMapEvents } from "react-leaflet"
import { Icon } from "../Icon"
import { api } from "../api"
import { fmt, useDesaIndex, type Desa } from "../data"
import { desaCenter, locateDesa } from "../geo"
import { TUJUAN, type Kontak, type Kunjungan as K, type KunjunganInput } from "../../shared/kunjungan.ts"
import { SOSMED_LABEL, type Penerima, type SosmedKind } from "../../shared/penerima.ts"
import { can, type User } from "../store"
import KontakPage from "./Kontak"
import { Badge, DataTable, Drawer, Pager, Rincian, useConfirm } from "./ui"
import { hari, nowHM, shiftDay, todayLocal, unique } from "./shared"

const SOSMED: SosmedKind[] = ["instagram", "facebook", "tiktok"]
type Pos = [number, number]

export default function Kunjungan({ user }: { user: User }) {
  const [tab, setTab] = useState<"kunjungan" | "kontak">(() => (location.hash.endsWith("/kontak") ? "kontak" : "kunjungan")) // #/panel/kunjungan/kontak dari Beranda
  const [editing, setEditing] = useState<K | "baru" | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  if (editing) return <Form user={user} initial={editing === "baru" ? null : editing} onDone={(m) => (setEditing(null), setNotice(m ?? null))} />
  return (
    <>
      <div className="ad-head">
        <div><h1 className="ad-title">{tab === "kunjungan" ? "Kunjungan" : "Kontak person"}</h1><p className="ad-sub">{tab === "kunjungan" ? "Catatan kunjungan lapangan beserta lokasi dan siapa yang ditemui." : "Orang yang bisa dihubungi di tiap desa: nomor, WhatsApp, dan media sosial."}</p></div>
        {tab === "kunjungan" && (
          <div className="ad-actions">
            <a className="ad-secondary" href="#/linimasa">
              <Icon name="route" size={18} /> Linimasa di peta
            </a>
            <button className="ad-primary" onClick={() => (setNotice(null), setEditing("baru"))}>
              <Icon name="plus" size={18} /> Catat kunjungan
            </button>
          </div>
        )}
      </div>
      <div className="ad-chips" role="group" aria-label="Bagian">
        <button className={tab === "kunjungan" ? "on" : ""} aria-pressed={tab === "kunjungan"} onClick={() => setTab("kunjungan")}>Kunjungan</button>
        <button className={tab === "kontak" ? "on" : ""} aria-pressed={tab === "kontak"} onClick={() => setTab("kontak")}>Kontak person</button>
      </div>
      {notice && <p className="ad-info" role="status">{notice}</p>}
      {tab === "kunjungan" ? <Daftar user={user} onEdit={(k) => (setNotice(null), setEditing(k))} /> : <KontakPage user={user} />}
    </>
  )
}

function Daftar({ user, onEdit }: { user: User; onEdit: (k: K) => void }) {
  const all = useDesaIndex()
  const [range, setRange] = useState<7 | 30 | 0>(30)
  const [rows, setRows] = useState<K[]>([])
  const [total, setTotal] = useState(0)
  const [page, setPage] = useState(1)
  const [per, setPer] = useState(25)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [reload, setReload] = useState(0)
  const places = useMemo(() => new Map((all ?? []).map((d) => [d.code, d])), [all])
  const { tanya, dialog } = useConfirm()
  const [detail, setDetail] = useState<K | null>(null)

  useEffect(() => setPage(1), [range, per])
  useEffect(() => {
    setLoading(true)
    const p = new URLSearchParams({ offset: String((page - 1) * per), limit: String(per) })
    if (range) p.set("dari", shiftDay(todayLocal(), -range))
    api<{ total: number; rows: K[] }>("GET", `/api/kunjungan?${p}`).then(({ data }) => {
      if (data.error) setError(data.error)
      else (setError(null), setTotal(data.total), setRows(data.rows))
      setLoading(false)
    })
  }, [range, page, per, reload])

  const remove = (k: K) =>
    tanya(`Hapus kunjungan ${hari(k.tanggal)}?`, `Kunjungan di ${places.get(k.desa)?.name ?? k.desa} ini dihapus selamanya dan tidak bisa dibatalkan.`, "Hapus kunjungan", async () => {
      const { data } = await api("DELETE", `/api/kunjungan/${k.id}`)
      data.error ? setError(data.error) : setReload((n) => n + 1)
    }, true)
  const canEdit = (k: K) => can(user, "verifikasi") || k.oleh_id === user.id

  return (
    <>
      <div className="ad-chips" role="group" aria-label="Rentang waktu">
        {([[7, "7 hari terakhir"], [30, "30 hari terakhir"], [0, "Semua"]] as const).map(([v, l]) => (
          <button key={v} className={range === v ? "on" : ""} aria-pressed={range === v} onClick={() => setRange(v)}>{l}</button>
        ))}
      </div>
      {error && <p className="ad-error" role="alert">{error}</p>}
      <DataTable
        caption="Daftar kunjungan"
        loading={loading}
        rows={rows}
        rowKey={(k) => k.id}
        onRowClick={setDetail}
        empty='Belum ada kunjungan di rentang ini. Tekan "Catat kunjungan" untuk memulai.'
        cols={[
          { key: "tgl", head: "Waktu", className: "nowrap", cell: (k) => (<><strong>{hari(k.tanggal)}</strong><small>{k.mulai}{k.selesai && `–${k.selesai}`}</small></>) },
          { key: "wil", head: "Lokasi", cell: (k) => { const d = places.get(k.desa); return d ? (<>{d.name}<small>Kec. {d.kecName}, {d.kabName}</small></>) : k.desa } },
          { key: "tuj", head: "Tujuan", cell: (k) => (<><Badge tone="green">{k.tujuan}</Badge>{k.catatan && <small>{k.catatan}</small>}</>) },
          { key: "ber", head: "Bertemu", cell: (k) => (k.penerima.length || k.kontak ? (<>{k.penerima.map((p) => p.nama).join(", ")}{k.kontak && <small>Kontak: {k.kontak.nama}{k.kontak.jabatan && ` (${k.kontak.jabatan})`}</small>}</>) : <span className="ad-muted">–</span>) },
          { key: "oleh", head: "Dicatat oleh", cell: (k) => k.oleh },
          { key: "aksi", head: <span className="ad-sr">Aksi</span>, className: "aksi", cell: (k) => (
            <div className="ad-actions">
              {k.tautan && <a className="ad-secondary ad-sm" href={k.tautan} target="_blank" rel="noopener noreferrer">Dokumentasi</a>}
              {canEdit(k) && <button className="ad-secondary ad-sm" onClick={() => onEdit(k)}><Icon name="edit" size={14} /> Ubah</button>}
              {canEdit(k) && <button className="ad-danger ad-sm" onClick={() => remove(k)} aria-label="Hapus kunjungan"><Icon name="trash" size={14} /> Hapus</button>}
            </div>
          ) },
        ]}
      />
      <Pager total={total} page={page} per={per} onPage={setPage} onPer={setPer} />
      {dialog}
      {detail && (
        <Drawer
          title={`Kunjungan ${hari(detail.tanggal)}`}
          sub={detail.tujuan}
          onClose={() => setDetail(null)}
          footer={
            <div className="ad-actions">
              {canEdit(detail) && <button className="ad-primary" onClick={() => (setDetail(null), onEdit(detail))}><Icon name="edit" size={16} /> Ubah</button>}
              {canEdit(detail) && <button className="ad-danger" onClick={() => (setDetail(null), remove(detail))}><Icon name="trash" size={16} /> Hapus</button>}
              <button className="ad-secondary" onClick={() => setDetail(null)}>Tutup</button>
            </div>
          }
        >
          <Rincian judul="Waktu dan lokasi" items={[
            ["Tanggal", hari(detail.tanggal)], ["Jam", `${detail.mulai}${detail.selesai ? ` – ${detail.selesai}` : ""}`],
            ["Desa/kelurahan", places.get(detail.desa)?.name ?? detail.desa], ["Kecamatan", places.get(detail.desa)?.kecName ?? ""], ["Kabupaten/kota", places.get(detail.desa)?.kabName ?? ""],
            ["Koordinat", `${detail.lat}, ${detail.lng}`],
          ]} />
          <Rincian judul="Yang ditemui" items={[
            ["Penerima beasiswa", detail.penerima.map((p) => p.nama).join(", ")],
            ["Kontak person", detail.kontak ? `${detail.kontak.nama}${detail.kontak.jabatan ? ` (${detail.kontak.jabatan})` : ""}` : ""],
            ["Telepon", detail.kontak?.hp ?? ""],
          ]} />
          <Rincian judul="Catatan" items={[
            ["Catatan", detail.catatan],
            ["Dokumentasi", detail.tautan ? <a href={detail.tautan} target="_blank" rel="noopener noreferrer" style={{ color: "var(--brand)" }}>{detail.tautan}</a> : ""],
            ["Dicatat oleh", detail.oleh],
          ]} />
        </Drawer>
      )}
    </>
  )
}

// ---------------------------------------------------------------------------
type Draft = {
  v: { tanggal: string; mulai: string; selesai: string; tujuan: string; catatan: string; tautan: string }
  pos: Pos | null
  source: string
  desa: string
  penerima: { id: string; nama: string }[]
  kmode: "none" | "ada" | "baru"
  kontakId: string
  kbaru: Record<string, string>
}
const draftKey = (u: User) => `kunjungan:draf:${u.id}`
const readDraft = (u: User): Draft | null => {
  try {
    return JSON.parse(localStorage.getItem(draftKey(u)) ?? "null")
  } catch {
    return null // penyimpanan diblokir/rusak: lanjut tanpa draf
  }
}

function Form({ user, initial, onDone }: { user: User; initial: K | null; onDone: (message?: string) => void }) {
  const all = useDesaIndex()
  if (all === undefined) return <p className="ad-muted">Memuat…</p>
  if (all === null) return <p className="ad-error">Daftar desa gagal dimuat. Muat ulang halaman.</p>
  return <FormBody user={user} all={all} initial={initial} onDone={onDone} />
}

function FormBody({ user, all, initial, onDone }: { user: User; all: Desa[]; initial: K | null; onDone: (m?: string) => void }) {
  const draft = useMemo(() => (initial ? null : readDraft(user)), [])
  const [restored, setRestored] = useState(!!draft)
  const [v, setV] = useState(
    draft?.v ?? { tanggal: initial?.tanggal ?? todayLocal(), mulai: initial?.mulai ?? nowHM(), selesai: initial?.selesai ?? "", tujuan: initial?.tujuan ?? "Silaturahmi", catatan: initial?.catatan ?? "", tautan: initial?.tautan ?? "" },
  )
  const [pos, setPos] = useState<Pos | null>(draft?.pos ?? (initial ? [initial.lat, initial.lng] : null))
  const [source, setSource] = useState(draft?.source ?? (initial ? "tersimpan" : ""))
  const [desa, setDesa] = useState(draft?.desa ?? initial?.desa ?? "")
  const byCode = useMemo(() => new Map(all.map((d) => [d.code, d])), [all])
  const [kab, setKab] = useState(byCode.get(desa)?.kab ?? "")
  const [kec, setKec] = useState(byCode.get(desa)?.kec ?? "")
  const [penerima, setPenerima] = useState(draft?.penerima ?? initial?.penerima ?? [])
  const [kmode, setKmode] = useState<Draft["kmode"]>(draft?.kmode ?? (initial?.kontak ? "ada" : "none"))
  const [kontakId, setKontakId] = useState(draft?.kontakId ?? initial?.kontak?.id ?? "")
  const [kbaru, setKbaru] = useState<Record<string, string>>(draft?.kbaru ?? { nama: "", jabatan: "", hp: "", instagram: "", facebook: "", tiktok: "" })
  const [kontakList, setKontakList] = useState<Kontak[]>([])
  const [note, setNote] = useState<string | null>(null)
  const [gps, setGps] = useState(false)
  const [picker, setPicker] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const kabs = useMemo(() => unique(all, "kab"), [all])
  const kecs = useMemo(() => unique(all.filter((d) => d.kab === kab), "kec"), [all, kab])
  const desas = useMemo(() => all.filter((d) => d.kec === kec), [all, kec])
  const bind = (k: keyof Draft["v"]) => ({ value: v[k], onChange: (e: { target: { value: string } }) => setV({ ...v, [k]: e.target.value }) })

  // Draf di perangkat: koneksi lapangan sering putus; isian tak hilang sebelum berhasil terkirim.
  useEffect(() => {
    if (initial) return
    const t = setTimeout(() => {
      try {
        localStorage.setItem(draftKey(user), JSON.stringify({ v, pos, source, desa, penerima, kmode, kontakId, kbaru } satisfies Draft))
      } catch {
        // penyimpanan penuh/diblokir: tidak fatal
      }
    }, 400)
    return () => clearTimeout(t)
  }, [v, pos, source, desa, penerima, kmode, kontakId, kbaru])
  const clearDraft = () => {
    try {
      localStorage.removeItem(draftKey(user))
    } catch {
      // abaikan
    }
  }

  useEffect(() => {
    if (!desa) return setKontakList([])
    api<{ rows: Kontak[] }>("GET", `/api/kontak?desa=${desa}`).then(({ data }) => setKontakList(data.rows ?? []))
  }, [desa])

  async function setPoint(lat: number, lng: number, src: string) {
    setPos([lat, lng])
    setSource(src)
    setNote(null)
    const code = await locateDesa(lat, lng)
    const d = code ? byCode.get(code) : undefined
    if (d) (setKab(d.kab), setKec(d.kec), setDesa(d.code))
    else setNote("Titik ini di luar batas desa yang dikenal. Pilih desa secara manual.")
  }
  async function chooseDesa(code: string) {
    setDesa(code)
    const d = byCode.get(code)
    const c = d && (await desaCenter(d))
    if (c) (setPos(c), setSource("desa"))
  }
  function useGps() {
    if (!navigator.geolocation) return setNote("Perangkat ini tidak mendukung GPS. Tunjuk di peta atau pilih desa.")
    setGps(true)
    setNote(null)
    navigator.geolocation.getCurrentPosition(
      (p) => (setGps(false), setPoint(p.coords.latitude, p.coords.longitude, "gps")),
      (e) => (setGps(false), setNote(e.code === 1 ? "Izin lokasi ditolak. Izinkan lokasi di pengaturan browser, atau tunjuk di peta." : "Lokasi belum ditemukan. Coba di tempat terbuka, atau tunjuk di peta.")),
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 30000 },
    )
  }

  // Batal/Kembali = pilihan sadar: draf ikut dibuang. Draf hanya bertahan bila halaman tertutup tanpa sengaja atau koneksi putus.
  const cancel = () => (clearDraft(), onDone())

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setError(null)
    if (!desa || !pos) return setError("Tentukan lokasi: pakai GPS, tunjuk di peta, atau pilih desa.")
    const kontak: KunjunganInput["kontak"] =
      kmode === "ada" && kontakId ? { id: kontakId } : kmode === "baru" && kbaru.nama.trim() ? { nama: kbaru.nama, jabatan: kbaru.jabatan, hp: kbaru.hp, sosmed: { instagram: kbaru.instagram, facebook: kbaru.facebook, tiktok: kbaru.tiktok } } : null
    const body: KunjunganInput = { ...v, lat: pos[0], lng: pos[1], desa, penerima: penerima.map((p) => p.id), kontak }
    setBusy(true)
    const { status, data } = await api(initial ? "PUT" : "POST", initial ? `/api/kunjungan/${initial.id}` : "/api/kunjungan", body)
    setBusy(false)
    if (status === 0) return setError("Tidak ada koneksi. Isian aman tersimpan sebagai draf di perangkat ini; coba kirim lagi saat sinyal kembali.")
    if (data.error) return setError(data.error)
    clearDraft()
    onDone("Kunjungan tersimpan.")
  }

  return (
    <form className="ad-form ad-visit-form" onSubmit={submit} noValidate>
      <button type="button" className="ad-back" onClick={cancel}>
        <Icon name="chevron" size={16} /> Kembali
      </button>
      <h1 className="ad-title">{initial ? "Ubah kunjungan" : "Catat kunjungan"}</h1>
      {restored && (
        <p className="ad-info">
          Draf yang belum terkirim dipulihkan.{" "}
          <button type="button" className="ad-linkbtn" onClick={cancel}>Buang draf</button>
        </p>
      )}

      <details className="ad-details" open>
        <summary>Kapan &amp; untuk apa</summary>
        <div>
          <div className="ad-grid2">
            <label>Tanggal<input type="date" {...bind("tanggal")} max={shiftDay(todayLocal(), 1)} /></label>
            <label>Tujuan
              <select {...bind("tujuan")}>
                {TUJUAN.map((t) => <option key={t}>{t}</option>)}
              </select>
            </label>
          </div>
          <div className="ad-grid2">
            <label>Jam mulai<input type="time" {...bind("mulai")} /></label>
            <label>Jam selesai (opsional)<input type="time" {...bind("selesai")} /></label>
          </div>
        </div>
      </details>

      <details className="ad-details" open>
        <summary>Lokasi</summary>
        <div>
          <div className="ad-actions">
            <button type="button" className="ad-primary" onClick={useGps} disabled={gps}>
              <Icon name="pin" size={18} /> {gps ? "Mencari lokasi…" : "Pakai lokasi saya"}
            </button>
            <button type="button" className={`ad-secondary ${picker ? "on" : ""}`} onClick={() => setPicker(!picker)} aria-pressed={picker}>
              <Icon name="map" size={18} /> Tunjuk di peta
            </button>
          </div>
          {picker && <Picker pos={pos} onPick={(la, ln) => setPoint(la, ln, "peta")} />}
          {note && <p className="ad-warn" role="status">{note}</p>}
          <label>Kabupaten/kota
            <select value={kab} onChange={(e) => (setKab(e.target.value), setKec(""), setDesa(""))}>
              <option value="">Pilih kabupaten/kota</option>
              {kabs.map((k) => <option key={k.code} value={k.code}>{k.label}</option>)}
            </select>
          </label>
          <label>Kecamatan
            <select value={kec} disabled={!kab} onChange={(e) => (setKec(e.target.value), setDesa(""))}>
              <option value="">{kab ? "Pilih kecamatan" : "Pilih kabupaten/kota dulu"}</option>
              {kecs.map((k) => <option key={k.code} value={k.code}>{k.label}</option>)}
            </select>
          </label>
          <label>Desa/kelurahan
            <select value={desa} disabled={!kec} onChange={(e) => chooseDesa(e.target.value)}>
              <option value="">{kec ? "Pilih desa/kelurahan" : "Pilih kecamatan dulu"}</option>
              {desas.map((d) => <option key={d.code} value={d.code}>{d.name}</option>)}
            </select>
          </label>
          {pos && (
            <small className="ad-muted">
              Titik di peta: {pos[0].toFixed(5)}, {pos[1].toFixed(5)} ({source === "gps" ? "dari GPS" : source === "peta" ? "ditunjuk di peta" : source === "desa" ? "tengah desa" : "tersimpan"})
            </small>
          )}
        </div>
      </details>

      <details className="ad-details" open>
        <summary>Yang ditemui</summary>
        <div>
          <PenerimaPicker desa={desa} chosen={penerima} onChange={setPenerima} />
          <fieldset className="ad-chips">
            <legend>Kontak person</legend>
            {([["none", "Tanpa kontak"], ["ada", "Yang sudah ada"], ["baru", "Kontak baru"]] as const).map(([m, l]) => (
              <button type="button" key={m} className={kmode === m ? "on" : ""} onClick={() => setKmode(m)}>{l}</button>
            ))}
          </fieldset>
          {kmode === "ada" && (
            <label>Pilih kontak
              <select value={kontakId} onChange={(e) => setKontakId(e.target.value)}>
                <option value="">{desa ? (kontakList.length ? "Pilih kontak" : "Belum ada kontak di desa ini") : "Pilih desa dulu"}</option>
                {kontakList.map((k) => <option key={k.id} value={k.id}>{k.nama}{k.jabatan && ` — ${k.jabatan}`}</option>)}
              </select>
            </label>
          )}
          {kmode === "baru" && (
            <>
              <label>Nama<input value={kbaru.nama} onChange={(e) => setKbaru({ ...kbaru, nama: e.target.value })} /></label>
              <label>Jabatan<input value={kbaru.jabatan} onChange={(e) => setKbaru({ ...kbaru, jabatan: e.target.value })} placeholder="mis. Kepala Dusun" /></label>
              <label>No. HP / WhatsApp<input value={kbaru.hp} inputMode="tel" onChange={(e) => setKbaru({ ...kbaru, hp: e.target.value })} /></label>
              {SOSMED.map((k) => (
                <label key={k}>{SOSMED_LABEL[k]}<input value={kbaru[k]} autoCapitalize="none" placeholder="@akun atau tautan" onChange={(e) => setKbaru({ ...kbaru, [k]: e.target.value })} /></label>
              ))}
              <small className="ad-muted">Kontak baru otomatis disimpan untuk desa ini dan bisa dipilih lagi di kunjungan berikutnya.</small>
            </>
          )}
        </div>
      </details>

      <details className="ad-details" open>
        <summary>Catatan &amp; dokumentasi</summary>
        <div>
          <label>Catatan<textarea {...bind("catatan")} rows={3} /></label>
          <label>Tautan dokumentasi (opsional)<input {...bind("tautan")} inputMode="url" autoCapitalize="none" placeholder="https://… (postingan, album foto)" /></label>
        </div>
      </details>

      {error && <p className="ad-error" role="alert">{error}</p>}
      <div className="ad-sticky glass">
        <button className="ad-primary" type="submit" disabled={busy}>{busy ? "Menyimpan…" : "Simpan"}</button>
        <button className="ad-secondary" type="button" onClick={cancel}>Batal</button>
      </div>
    </form>
  )
}

function Picker({ pos, onPick }: { pos: Pos | null; onPick: (lat: number, lng: number) => void }) {
  return (
    <MapContainer center={pos ?? [-8.65, 116.5]} zoom={pos ? 15 : 9} className="ad-picker" scrollWheelZoom={false}>
      <TileLayer url="https://tile.openstreetmap.org/{z}/{x}/{y}.png" maxZoom={19} attribution="&copy; OpenStreetMap" />
      <Taps onPick={onPick} />
      {pos && <CircleMarker center={pos} radius={10} pathOptions={{ color: "#1d6947", fillColor: "#43a878", fillOpacity: 0.9 }} />}
      <Follow pos={pos} />
    </MapContainer>
  )
}
function Taps({ onPick }: { onPick: (lat: number, lng: number) => void }) {
  useMapEvents({ click: (e) => onPick(e.latlng.lat, e.latlng.lng) })
  return null
}
function Follow({ pos }: { pos: Pos | null }) {
  const map = useMap()
  useEffect(() => {
    if (pos) map.setView(pos, Math.max(map.getZoom(), 14))
  }, [pos?.[0], pos?.[1]])
  return null
}

/** Cari penerima untuk ditandai sebagai "bertemu". Bila desa sudah dipilih, daftar awalnya penerima di desa itu. */
function PenerimaPicker({ desa, chosen, onChange }: { desa: string; chosen: { id: string; nama: string }[]; onChange: (p: { id: string; nama: string }[]) => void }) {
  const [q, setQ] = useState("")
  const [dq, setDq] = useState("")
  const [onlyDesa, setOnlyDesa] = useState(true)
  const [found, setFound] = useState<Penerima[]>([])
  useEffect(() => {
    const t = setTimeout(() => setDq(q.trim()), 300)
    return () => clearTimeout(t)
  }, [q])
  useEffect(() => {
    let live = true
    const p = new URLSearchParams({ limit: "8" })
    if (dq) p.set("q", dq)
    if (onlyDesa && desa) p.set("desa", desa)
    if (!dq && !(onlyDesa && desa)) return setFound([])
    api<{ rows: Penerima[] }>("GET", `/api/penerima?${p}`).then(({ data }) => live && setFound(data.rows ?? []))
    return () => {
      live = false
    }
  }, [dq, desa, onlyDesa])
  const options = found.filter((p) => !chosen.some((c) => c.id === p.id))
  return (
    <>
      <label>Penerima beasiswa yang ditemui
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Cari nama…" />
      </label>
      {desa && (
        <label className="ad-consent">
          <input type="checkbox" checked={onlyDesa} onChange={(e) => setOnlyDesa(e.target.checked)} /> Hanya penerima di desa ini
        </label>
      )}
      {chosen.length > 0 && (
        <div className="ad-tags">
          {chosen.map((p) => (
            <button type="button" key={p.id} onClick={() => onChange(chosen.filter((c) => c.id !== p.id))} aria-label={`Hapus ${p.nama}`}>
              {p.nama} <Icon name="x" size={12} />
            </button>
          ))}
        </div>
      )}
      {options.length > 0 && (
        <div className="ad-checks">
          {options.map((p) => (
            <button type="button" key={p.id} className="ad-pickrow" onClick={() => onChange([...chosen, { id: p.id, nama: p.nama }])}>
              <Icon name="plus" size={14} /> {p.nama} <small>{p.sekolah}</small>
            </button>
          ))}
        </div>
      )}
    </>
  )
}
