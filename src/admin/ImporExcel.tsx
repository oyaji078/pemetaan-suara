import { useEffect, useMemo, useRef, useState } from "react"
import { Icon } from "../Icon"
import { api } from "../api"
import { fmt, useDesaIndex } from "../data"
import { maskNik } from "../../shared/nik.ts"
import { IMPORT_FIELDS, autoMap, detectHeaderRow, matchTemplate, normalizeRow, templateOf, toRecords, type Cell, type FieldKey, type Issue, type Mapping, type Template } from "../../shared/impor.ts"
import type { Jenis, PenerimaInput } from "../../shared/penerima.ts"
import { downloadRows, readWorkbook, type Sheet } from "../xlsxio"
import { unique } from "./shared"
import { DataTable, Dialog, Pager } from "./ui"

type Rec = Partial<Record<FieldKey, Cell>>
type Verdict = { ok: boolean; pending?: boolean; error?: string; duplikat?: boolean }
type Item = { row: number; src: Cell[]; rec: Rec; input: PenerimaInput | null; issues: Issue[] }
type Kind = "ok" | "pending" | "warn" | "error" | "dup" | "wait"
const MAX_ROWS = 5000
const BATCH = 100
const PAGE = 25
const FIELD_LABEL = Object.fromEntries(IMPORT_FIELDS.map((f) => [f.key, f.label])) as Record<FieldKey, string>
const short = (c: Cell) => String(c ?? "").slice(0, 40)

export default function ImporExcel({ jenis, onBack, onDone }: { jenis: Jenis; onBack: () => void; onDone: (message: string) => void }) {
  const all = useDesaIndex()
  const [step, setStep] = useState<"upload" | "map" | "check" | "done">("upload")
  const [sheets, setSheets] = useState<Sheet[]>([])
  const [sheetIdx, setSheetIdx] = useState(0)
  const [fileName, setFileName] = useState("")
  const [headerRow, setHeaderRow] = useState(0)
  const [mapping, setMapping] = useState<Mapping>([])
  const [how, setHow] = useState<string[]>([])
  const [tplUsed, setTplUsed] = useState<string | null>(null)
  const [saveTpl, setSaveTpl] = useState(false)
  const [tplName, setTplName] = useState("")
  const [templates, setTemplates] = useState<Template[]>([])
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  // langkah periksa
  const [defKab, setDefKab] = useState("")
  const [defKec, setDefKec] = useState("")
  const [defaultDesa, setDefaultDesa] = useState("")
  const [edits, setEdits] = useState<Record<number, Rec>>({})
  const [onlyBad, setOnlyBad] = useState(false)
  const [page, setPage] = useState(1)
  const [per, setPer] = useState(PAGE)
  const [open, setOpen] = useState<number | null>(null)
  const [checking, setChecking] = useState(false)
  const [ver, bump] = useState(0) // naik setiap hasil pemeriksaan server datang
  const cache = useRef(new Map<string, Verdict>())
  const run = useRef(0)
  // langkah hasil
  const [progress, setProgress] = useState(0)
  const [results, setResults] = useState<Map<number, Verdict> | null>(null)

  const sheet = sheets[sheetIdx]
  const data = useMemo(() => (sheet ? sheet.rows.slice(headerRow + 1) : []), [sheet, headerRow])
  const headers = useMemo(() => Array.from({ length: mapping.length }, (_, i) => sheet?.rows[headerRow]?.[i] ?? ""), [sheet, headerRow, mapping.length])
  const places = useMemo(() => new Map((all ?? []).map((d) => [d.code, d])), [all])

  function applySheet(s: Sheet[], idx: number, tpls: Template[], hr = detectHeaderRow(s[idx].rows)) {
    setLewati(new Set())
    const rows = s[idx].rows
    const width = Math.max(1, ...rows.slice(0, 60).map((r) => r.length))
    const hdr = Array.from({ length: width }, (_, i) => rows[hr]?.[i] ?? "")
    const g = autoMap(hdr, rows.slice(hr + 1, hr + 31), all ?? [])
    const m: Mapping = g.map((x) => x.field)
    const h: string[] = g.map((x) => x.how)
    const t = matchTemplate(hdr, tpls)
    if (t) {
      const used = new Set(t.mapping.filter(Boolean))
      m.forEach((f, i) => {
        if (t.mapping[i]) (m[i] = t.mapping[i], (h[i] = "templat"))
        else if (f && used.has(f)) (m[i] = "", (h[i] = ""))
      })
    }
    setTplUsed(t?.tpl.nama ?? null)
    setSheetIdx(idx)
    setHeaderRow(hr)
    setMapping(m)
    setHow(h)
    setEdits({})
  }

  async function load(file: File) {
    setError(null)
    setBusy(true)
    try {
      if (file.size > 15 * 1024 * 1024) throw new Error("Berkas terlalu besar (maks. 15 MB).")
      const s = (await readWorkbook(await file.arrayBuffer())).filter((x) => x.rows.length > 1 || detectHeaderRow(x.rows) < 0)
      if (!s.length) throw new Error("Tidak ada lembar yang berisi data.")
      const idx = s.reduce((b, x, i) => (x.rows.length > s[b].rows.length ? i : b), 0)
      if (s[idx].rows.length > MAX_ROWS + 1) throw new Error(`Maksimal ${fmt(MAX_ROWS)} baris per impor. Pecah berkasnya.`)
      const { data: t } = await api<{ templat: Template[] }>("GET", "/api/impor/format")
      const tpls = t.templat ?? []
      setTemplates(tpls)
      setSheets(s)
      setFileName(file.name)
      applySheet(s, idx, tpls)
      setStep("map")
    } catch (e) {
      setError(e instanceof Error ? e.message : "Berkas tidak bisa dibaca. Pastikan .xlsx, .xls, atau .csv.")
    }
    setBusy(false)
  }

  const missing = (["nik", "nama"] as FieldKey[]).filter((f) => !mapping.includes(f))
  const dupFields = [...new Set(mapping.filter((f, i) => f && mapping.indexOf(f) !== i))] as FieldKey[]

  async function toCheck() {
    setError(null)
    if (saveTpl && headerRow >= 0 && tplName.trim()) {
      const { data: r } = await api("POST", "/api/impor/format", { nama: tplName.trim(), mapping: templateOf(headers, mapping) })
      if (r.error) return setError(r.error)
    }
    cache.current.clear()
    setPage(1)
    setOpen(null)
    setStep("check")
  }

  const items = useMemo<Item[]>(() => {
    if (step === "upload" || step === "map" || !all) return []
    const seen = new Map<string, number>()
    return toRecords(data, mapping).map(({ row, rec }) => {
      const r = { ...rec, ...edits[row] }
      const n = normalizeRow(r, { desa: all, defaultDesa })
      const nik = n.input?.nik
      if (nik && seen.has(nik)) {
        const msg = `NIK sama dengan baris ${seen.get(nik)! + headerRow + 2} di berkas ini.`
        return { row, src: data[row], rec: r, input: null, issues: [...n.issues, { level: "error" as const, msg }] }
      }
      if (nik) seen.set(nik, row)
      return { row, src: data[row], rec: r, ...n }
    })
  }, [step, all, data, mapping, edits, defaultDesa, headerRow])

  const key = (i: Item) => JSON.stringify(i.input)
  // Uji coba ke server (duplikat di database, izin wilayah, validasi) untuk baris yang belum pernah diperiksa.
  useEffect(() => {
    if (step !== "check") return
    const need = items.filter((i) => i.input && !cache.current.has(key(i)))
    const my = ++run.current
    if (!need.length) return setChecking(false)
    setChecking(true)
    ;(async () => {
      for (let i = 0; i < need.length; i += BATCH) {
        const part = need.slice(i, i + BATCH)
        const { data: d } = await api<{ hasil: Verdict[] }>("POST", "/api/penerima/import", { rows: part.map((p) => p.input), dry: true, jenis })
        if (my !== run.current) return
        if (d.error || !d.hasil) return (setError(d.error ?? "Pemeriksaan ke server gagal."), setChecking(false))
        part.forEach((p, k) => cache.current.set(key(p), d.hasil[k]))
        bump((t) => t + 1)
      }
      if (my === run.current) setChecking(false)
    })()
  }, [items, step])

  const verdict = (i: Item) => (i.input ? cache.current.get(key(i)) : undefined)
  const kindOf = (i: Item): { kind: Kind; label: string; msgs: string[] } => {
    const msgs = i.issues.map((x) => x.msg)
    if (!i.input) return { kind: "error", label: "Galat", msgs }
    const v = verdict(i)
    if (!v) return { kind: "wait", label: "Memeriksa…", msgs }
    if (!v.ok) return { kind: v.duplikat ? "dup" : "error", label: v.duplikat ? "Sudah terdata" : "Ditolak", msgs: [...msgs, v.error ?? ""] }
    if (v.pending) return { kind: "pending", label: "Siap · di luar wilayah Anda", msgs: [...msgs, "Tersimpan di wilayah yang sesuai KTP dan diverifikasi di sana. Di daftar Anda tampil merah (hanya baca) dan tidak dihitung sebagai pekerjaan Anda."] }
    return i.issues.length ? { kind: "warn", label: "Siap · periksa", msgs } : { kind: "ok", label: "Siap", msgs }
  }
  const kinds = useMemo(() => items.map(kindOf), [items, ver]) // eslint-disable-line
  const count = (k: Kind[]) => kinds.filter((x) => k.includes(x.kind)).length
  const bisa = items.filter((_, n) => ["ok", "warn", "pending"].includes(kinds[n].kind))
  const [lewati, setLewati] = useState<Set<number>>(new Set()) // baris yang sengaja tidak diimpor
  const ready = bisa.filter((i) => !lewati.has(i.row))
  const pilih = (rows: number[], ikut: boolean) => setLewati((lama) => {
    const s = new Set(lama)
    for (const r of rows) ikut ? s.delete(r) : s.add(r)
    return s
  })
  const shown = items.map((it, n) => ({ it, k: kinds[n] })).filter((x) => !onlyBad || ["error", "dup"].includes(x.k.kind))

  async function runImport() {
    setStep("done")
    setProgress(0)
    const out = new Map<number, Verdict>()
    for (let i = 0; i < ready.length; i += BATCH) {
      const part = ready.slice(i, i + BATCH)
      const { data: d } = await api<{ hasil: Verdict[] }>("POST", "/api/penerima/import", { rows: part.map((p) => p.input), jenis })
      part.forEach((p, k) => out.set(p.row, d.hasil?.[k] ?? { ok: false, error: d.error ?? "Gagal mengirim ke server." }))
      setProgress((i + part.length) / ready.length)
    }
    setResults(new Map(out))
  }

  // Baris yang tidak masuk: dilewati (galat/duplikat) atau ditolak server saat impor; alasan ikut diunduh.
  const problems = results
    ? items.flatMap((it, n) => {
        const r = results.get(it.row)
        return r?.ok ? [] : [{ it, why: r?.error ? [r.error] : lewati.has(it.row) ? ["Tidak dipilih"] : kinds[n].msgs.filter(Boolean) }]
      })
    : []

  const kabs = useMemo(() => unique(all ?? [], "kab"), [all])
  const kecs = useMemo(() => unique((all ?? []).filter((d) => d.kab === defKab), "kec"), [all, defKab])
  const desas = useMemo(() => (all ?? []).filter((d) => d.kec === defKec), [all, defKec])

  if (all === undefined) return <p className="ad-muted">Memuat…</p>
  if (all === null) return <p className="ad-error">Daftar desa gagal dimuat. Muat ulang halaman.</p>

  return (
    <div className="ad-import">
      <button type="button" className="ad-back" onClick={step === "map" ? () => setStep("upload") : step === "check" ? () => setStep("map") : onBack} disabled={step === "done" && !results}>
        <Icon name="chevron" size={16} /> {step === "upload" || step === "done" ? "Kembali ke daftar" : "Kembali"}
      </button>
      <h1 className="ad-title">Impor Excel</h1>
      <p className="ad-muted">
        {step === "upload" && "Format kolom bebas: kolom dikenali otomatis dan bisa Anda koreksi."}
        {step === "map" && `1) Cek kolom · ${fileName}`}
        {step === "check" && "2) Periksa data sebelum diimpor"}
        {step === "done" && "3) Hasil impor"}
      </p>

      {step === "upload" && (
        <section className="ad-card">
          <label className="ad-drop">
            <Icon name="upload" size={34} />
            <strong>{busy ? "Membaca…" : "Pilih berkas Excel atau CSV"}</strong>
            <span className="ad-muted">.xlsx, .xls, atau .csv</span>
            <input type="file" hidden accept=".xlsx,.xls,.csv" disabled={busy} onChange={(e) => (e.target.files?.[0] && load(e.target.files[0]), (e.target.value = ""))} />
          </label>
          <ul className="ad-muted ad-scan-tips">
            <li>Kolom yang wajib ada: NIK dan Nama. Desa/kecamatan membantu, tapi bisa diganti desa bawaan.</li>
            <li>Format kolom NIK sebaiknya <b>Teks</b>. Bila NIK sudah jadi angka (mis. 5.2E+15), Excel sudah membulatkannya dan tidak bisa dipulihkan.</li>
            <li>Maksimal {fmt(MAX_ROWS)} baris dan 15 MB per berkas.</li>
          </ul>
          {error && <p className="ad-error" role="alert">{error}</p>}
        </section>
      )}

      {step === "map" && sheet && (
        <>
          <div className="ad-filters">
            {sheets.length > 1 && (
              <select aria-label="Lembar" value={sheetIdx} onChange={(e) => applySheet(sheets, Number(e.target.value), templates)}>
                {sheets.map((s, i) => (
                  <option key={s.name} value={i}>Lembar: {s.name} ({s.rows.length - 1 - detectHeaderRow(s.rows)} baris)</option>
                ))}
              </select>
            )}
            <label className="ad-inline">
              Judul ada di baris (0 = tanpa judul)
              <input type="number" min={0} max={Math.min(sheet.rows.length - 1, 30)} value={headerRow + 1} onChange={(e) => applySheet(sheets, sheetIdx, templates, Math.max(-1, Math.min(sheet.rows.length - 2, Number(e.target.value) - 1)))} />
            </label>
          </div>
          {tplUsed && <p className="ad-info">Memakai templat tersimpan: <b>{tplUsed}</b>.</p>}
          <p className="ad-muted">{fmt(data.length)} baris data. Pilih arti tiap kolom; yang tidak perlu biarkan "Abaikan".</p>

          <DataTable
            caption="Pemetaan kolom berkas"
            rows={headers.map((h, i) => ({ h, i }))}
            rowKey={(r) => String(r.i)}
            cols={[
              { key: "k", head: "Kolom di berkas", cell: ({ h, i }) => <strong>{String(h) || `(kolom ${i + 1})`}</strong> },
              { key: "c", head: "Contoh isi", cell: ({ i }) => <span className="ad-muted">{data.slice(0, 40).map((r) => short(r[i])).filter(Boolean).slice(0, 3).join(" · ") || "(kosong)"}</span> },
              { key: "a", head: "Arti kolom", cell: ({ h, i }) => (
                <select aria-label={`Arti kolom ${String(h) || i + 1}`} value={mapping[i]} onChange={(e) => (setMapping(mapping.map((m, j) => (j === i ? (e.target.value as FieldKey | "") : m))), setHow(how.map((x, j) => (j === i ? "" : x))))} style={{ height: 36, minWidth: 200, border: "1px solid var(--line-2)", borderRadius: 8, padding: "0 8px", background: "var(--surface)" }}>
                  <option value="">Abaikan</option>
                  {IMPORT_FIELDS.map((f) => (
                    <option key={f.key} value={f.key}>{f.label}</option>
                  ))}
                </select>
              ) },
              { key: "h", head: "Dikenali dari", cell: ({ i }) => (mapping[i] ? <span className="ad-muted">{how[i] === "judul" ? "judul kolom" : how[i] === "isi" ? "isi kolom" : how[i] === "templat" ? "templat tersimpan" : "pilihan Anda"}</span> : "") },
            ]}
          />

          {missing.length > 0 && <p className="ad-error" role="alert">Kolom wajib belum dipilih: {missing.map((f) => FIELD_LABEL[f]).join(", ")}.</p>}
          {dupFields.length > 0 && <p className="ad-warn">Dipakai di lebih dari satu kolom: {dupFields.map((f) => FIELD_LABEL[f]).join(", ")}. Hanya nilai dari kolom pertama yang terisi yang dipakai.</p>}

          <section className="ad-card">
            {headerRow >= 0 && <label className="ad-consent">
              <input type="checkbox" checked={saveTpl} onChange={(e) => setSaveTpl(e.target.checked)} />
              Simpan pemetaan ini sebagai templat (dikenali otomatis untuk berkas dengan judul kolom yang sama)
            </label>}
            {headerRow >= 0 && saveTpl && <input className="ad-tplname" value={tplName} onChange={(e) => setTplName(e.target.value)} placeholder="Nama templat, mis. Format Dinas Pendidikan" maxLength={80} aria-label="Nama templat" />}
            {error && <p className="ad-error" role="alert">{error}</p>}
            <button className="ad-primary" disabled={missing.length > 0 || (headerRow >= 0 && saveTpl && !tplName.trim())} onClick={toCheck}>
              Lanjut: periksa data
            </button>
          </section>
        </>
      )}

      {step === "check" && (
        <>
          <section className="ad-card">
            <strong>Desa bawaan</strong>
            <p className="ad-muted">Dipakai untuk baris yang desanya kosong atau tidak dikenali.</p>
            <div className="ad-filters">
              <select aria-label="Kabupaten/kota bawaan" value={defKab} onChange={(e) => (setDefKab(e.target.value), setDefKec(""), setDefaultDesa(""))}>
                <option value="">Kabupaten/kota</option>
                {kabs.map((k) => (
                  <option key={k.code} value={k.code}>{k.label}</option>
                ))}
              </select>
              <select aria-label="Kecamatan bawaan" value={defKec} disabled={!defKab} onChange={(e) => (setDefKec(e.target.value), setDefaultDesa(""))}>
                <option value="">Kecamatan</option>
                {kecs.map((k) => (
                  <option key={k.code} value={k.code}>{k.label}</option>
                ))}
              </select>
              <select aria-label="Desa bawaan" value={defaultDesa} disabled={!defKec} onChange={(e) => setDefaultDesa(e.target.value)}>
                <option value="">Desa/kelurahan</option>
                {desas.map((d) => (
                  <option key={d.code} value={d.code}>{d.name}</option>
                ))}
              </select>
            </div>
          </section>

          <div className="ad-chips" role="group" aria-label="Ringkasan">
            <button className={!onlyBad ? "on" : ""} onClick={() => setOnlyBad(false)}>Semua {fmt(items.length)}</button>
            <button className={onlyBad ? "on" : ""} onClick={() => setOnlyBad(true)}>Bermasalah {fmt(count(["error", "dup"]))}</button>
          </div>
          <p className="ad-muted" role="status">
            Siap {fmt(count(["ok", "warn", "pending"]))} (di luar wilayah Anda, oranye: {fmt(count(["pending"]))}, perlu diperiksa {fmt(count(["warn"]))}) · sudah terdata {fmt(count(["dup"]))} · galat {fmt(count(["error"]))}
            {checking && " · memeriksa ke server…"}
          </p>
          {error && <p className="ad-error" role="alert">{error}</p>}

          <div className="ad-actions">
            <button className="ad-secondary ad-sm" onClick={() => pilih(bisa.map((i) => i.row), true)}>Pilih semua yang siap</button>
            <button className="ad-secondary ad-sm" onClick={() => pilih(bisa.map((i) => i.row), false)}>Kosongkan pilihan</button>
            <span className="ad-muted">{fmt(ready.length)} dari {fmt(bisa.length)} baris siap dipilih untuk diimpor</span>
          </div>

          <DataTable
            caption="Pratinjau data yang akan diimpor"
            rows={shown.slice((page - 1) * per, page * per)}
            rowKey={({ it }) => String(it.row)}
            rowTone={({ k }) => (k.kind === "pending" ? "orange" : k.kind === "error" || k.kind === "dup" ? "red" : undefined)}
            cols={[
              { key: "p", head: "Impor", cell: ({ it }) => {
                const siap = bisa.some((x) => x.row === it.row)
                return <input type="checkbox" aria-label={`Impor baris ${it.row + headerRow + 2}`} disabled={!siap} checked={siap && !lewati.has(it.row)} onChange={(e) => pilih([it.row], e.target.checked)} />
              } },
              { key: "b", head: "Baris", className: "nowrap", cell: ({ it }) => it.row + headerRow + 2 },
              { key: "n", head: "Nama dan NIK", cell: ({ it }) => (<><strong>{it.input?.nama ?? (String(it.rec.nama ?? "") || "(tanpa nama)")}</strong><small className="mono">{it.input ? maskNik(it.input.nik) : String(it.rec.nik ?? "-").slice(0, 20)}</small></>) },
              { key: "w", head: "Desa", cell: ({ it }) => (it.input ? places.get(it.input.desa)?.name ?? it.input.desa : <span className="ad-muted">–</span>) },
              { key: "s", head: "Status", cell: ({ k }) => (<><span className={`ad-chip ${k.kind === "ok" ? "ok" : k.kind === "error" || k.kind === "dup" ? "bad" : "todo"}`}>{k.label}</span>{k.msgs.filter(Boolean).map((m) => <small key={m}>{m}</small>)}</>) },
              { key: "a", head: <span className="ad-sr">Aksi</span>, className: "aksi", cell: ({ it }) => <button className="ad-secondary ad-sm" onClick={() => setOpen(it.row)}><Icon name="edit" size={14} /> Perbaiki</button> },
            ]}
          />
          <Pager total={shown.length} page={page} per={per} onPage={setPage} onPer={setPer} />
          {open !== null && (() => {
            const it = items.find((x) => x.row === open)
            return it ? (
              <Dialog title={`Perbaiki baris ${it.row + headerRow + 2}`} onClose={() => setOpen(null)} actions={<button className="ad-secondary" onClick={() => setOpen(null)}>Batal</button>}>
                <RowEditor rec={it.rec} onSave={(r) => (setEdits({ ...edits, [it.row]: r }), setOpen(null))} />
              </Dialog>
            ) : null
          })()}
          <div className="ad-sticky">
            <button className="ad-primary" disabled={checking || ready.length === 0} onClick={runImport}>
              {checking ? "Memeriksa…" : `Impor ${fmt(ready.length)} baris`}
            </button>
          </div>
        </>
      )}

      {step === "done" && (
        <section className="ad-card">
          {!results ? (
            <div role="status" className="ad-scan-progress">
              <div className="ad-bar"><i style={{ width: `${Math.round(progress * 100)}%` }} /></div>
              <p className="ad-muted">Mengimpor… {Math.round(progress * 100)}%</p>
            </div>
          ) : (
            <>
              <p className="ad-big">{fmt([...results.values()].filter((r) => r.ok).length)} <small>baris berhasil diimpor</small></p>
              <p className="ad-muted">
                {fmt([...results.values()].filter((r) => r.ok && r.pending).length)} di luar wilayah Anda (oranye) · {fmt([...results.values()].filter((r) => !r.ok && r.duplikat).length)} ternyata sudah terdata · {fmt([...results.values()].filter((r) => !r.ok && !r.duplikat).length)} gagal · {fmt(items.length - ready.length)} dilewati (bermasalah atau tidak dipilih)
              </p>
              <div className="ad-actions">
                {problems.length > 0 && (
                  <button className="ad-secondary" onClick={() => downloadRows("impor-bermasalah.xlsx", [[...headers.map(String), "Alasan"], ...problems.map((p) => [...headers.map((_, i) => p.it.src[i] ?? ""), p.why.join("; ")])])}>
                    <Icon name="upload" size={16} /> Unduh {fmt(problems.length)} baris bermasalah
                  </button>
                )}
                <button className="ad-primary" onClick={() => onDone(`Impor selesai: ${fmt([...results.values()].filter((r) => r.ok).length)} baris masuk.`)}>Selesai</button>
              </div>
            </>
          )}
        </section>
      )}
    </div>
  )
}

/** Perbaikan cepat per baris: NIK, nama, dan nama desa (dicocokkan ulang seperti biasa). */
function RowEditor({ rec, onSave }: { rec: Rec; onSave: (r: Rec) => void }) {
  const [nik, setNik] = useState(typeof rec.nik === "number" ? "" : String(rec.nik ?? ""))
  const [nama, setNama] = useState(String(rec.nama ?? ""))
  const [desa, setDesa] = useState(String(rec.desa ?? ""))
  return (
    <form className="ad-form ad-roweditor" onSubmit={(e) => (e.preventDefault(), onSave({ nik, nama, desa }))}>
      <label>NIK<input value={nik} inputMode="numeric" onChange={(e) => setNik(e.target.value)} /></label>
      <label>Nama<input value={nama} onChange={(e) => setNama(e.target.value)} /></label>
      <label>Desa/kelurahan<input value={desa} onChange={(e) => setDesa(e.target.value)} /></label>
      <button className="ad-primary" type="submit">Terapkan</button>
    </form>
  )
}
