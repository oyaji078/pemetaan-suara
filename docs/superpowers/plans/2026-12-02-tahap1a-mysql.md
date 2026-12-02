# Tahap 1a: Hanya MySQL — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:executing-plans (dikerjakan sendiri di sesi ini). Langkah memakai kotak centang.

**Goal:** Server hanya memakai MySQL, dan data pengembangan SQLite berpindah tanpa baris hilang.

**Architecture:** `compose.yaml` menyediakan MySQL lokal. `server/db.ts` membuang jalur SQLite; SQL mentah yang ada tetap (sudah lulus di MySQL). Skrip sekali pakai menyalin SQLite lama dalam satu transaksi.

**Tech Stack:** Node (menjalankan `.ts`/`.mjs` langsung), mysql2, drizzle-orm, Docker Compose, `node:sqlite` (hanya skrip pemindah).

**Spec:** [docs/superpowers/specs/2026-12-02-tahap1-fondasi-design.md](../specs/2026-12-02-tahap1-fondasi-design.md), bagian 1. Bagian 2–5 punya rencana sendiri sesudah ini.

## Global Constraints
- MySQL hanya di `127.0.0.1:3318`, volume bernama, database `suarapeta_dev` dan `suarapeta_test`. Kontainer `suarapeta-mysql-test` tidak disentuh.
- Cek server menolak mengosongkan database yang namanya tidak berakhiran `_test`.
- Skrip pemindah tidak mengubah berkas SQLite dan menolak tujuan yang tidak kosong.
- Sintaks TS harus bisa dihapus (tanpa parameter property, enum).
- Matikan API yang berjalan sebelum mengubah `db.ts`/`dev.env`, supaya `--watch` tidak mengisi akun demo ke database tujuan sebelum data dipindah.

## Review Focus
- Pemindahan dijalankan dua kali → ditolak, tidak ada baris tambahan.
- Nilai terlalu panjang untuk kolom MySQL (SQLite tidak menegakkannya) → seluruh pemindahan dibatalkan, nama tabel disebut.
- Isi berkas (BLOB) → byte sama persis.
- `TEST_DATABASE_URL` menunjuk database bukan `_test` → berhenti sebelum menghapus apa pun.
- Server dijalankan tanpa `DATABASE_URL` → pesan jelas, bukan diam-diam membuat database lain.

---

### Task 1: Server hanya MySQL

**Files:**
- Create: `compose.yaml`
- Modify: `server/db.ts`, `server/migrate.ts` (jalur `orm`, komentar SQLite), `server/penerima.ts` (`isUniqueConstraintError`), `server/app.check.ts`, `server/dev.env`, `scripts/backup.mjs`, `package.json`, `AGENTS.md`

**Interfaces:**
- Produces: `openDb(url?: string): Promise<Db>` (default `process.env.DATABASE_URL`; galat `DATABASE_URL wajib diisi…` bila kosong); `Db = { all, run, close, orm }` (`orm` wajib ada); `dbUji(url: string): boolean` (nama database berakhiran `_test`).
- URL uji bawaan: `mysql://root:ujicoba@127.0.0.1:3318/suarapeta_test`.

- [ ] **Step 1:** Matikan proses API yang berjalan.
- [ ] **Step 2: Tes yang gagal dulu** di `server/app.check.ts`, sebelum tabel dihapus:
```ts
await assert.rejects(openDb(""), /DATABASE_URL wajib/)
assert.equal(dbUji("mysql://u:p@127.0.0.1:3318/suarapeta_dev"), false)
assert.equal(dbUji("mysql://u:p@127.0.0.1:3318/suarapeta_test"), true)
assert.ok(dbUji(url), "Cek ini menghapus tabel: nama database wajib berakhiran _test.")
```
  Galat duplikat tiruan di tes balapan menjadi `{ errno: 1062 }`.
- [ ] **Step 3:** `node server/app.check.ts` → gagal (`dbUji` belum ada).
- [ ] **Step 4:** Tulis `compose.yaml` (`mysql:8.4`, root `ujicoba`, healthcheck, init membuat `suarapeta_test`) dan ubah berkas di atas. `dev.env`: `DATABASE_URL=mysql://root:ujicoba@127.0.0.1:3318/suarapeta_dev`, `DB_PATH` dihapus. Skrip `db:up`: `docker compose up -d --wait`. `backup.mjs` tinggal jalur MySQL.
- [ ] **Step 5:** `docker compose up -d --wait`, lalu `node server/app.check.ts` → `OK — aturan izin dan aksi server`; `tsc --noEmit` bersih.
- [ ] **Step 6:** Commit.

### Task 2: Pindahkan data SQLite

**Files:**
- Create: `scripts/pindah-sqlite.mjs`, `scripts/pindah-sqlite.check.mjs`
- Modify: `package.json` (`check`), `AGENTS.md`

**Interfaces:**
- Consumes: `openDb`, `migrate`, `dbUji` dari `server/db.ts`.
- Produces: `pindah(berkasSqlite: string, url: string): Promise<Record<string, number>>` (jumlah baris per tabel). CLI: `node --env-file=server/dev.env scripts/pindah-sqlite.mjs server/dev.sqlite`.
- Sumber wajib `schema_version` = 7. Bila nanti ada langkah 8 (enkripsi), skrip harus memigrasi tujuan sampai 7, menyalin, baru melanjutkan.

- [ ] **Step 1: Tes yang gagal dulu** `scripts/pindah-sqlite.check.mjs`: buat SQLite sementara (`users`, `berkas` dengan BLOB `[0,255,16,0]`, `schema_version` 7) dan database `_test` kosong, lalu:
```js
assert.deepEqual(await pindah(file, url), { users: 1, berkas: 1 })   // tabel kosong/tak ada tidak dilaporkan
assert.deepEqual([...(await db.all("SELECT data FROM berkas"))[0].data], [0, 255, 16, 0])
await assert.rejects(pindah(file, url), /tidak kosong/)
// sumber kedua: nama 200 karakter (kolom VARCHAR(120)) setelah tujuan dikosongkan
await assert.rejects(pindah(fileKepanjangan, url), /users/)
assert.equal((await db.all("SELECT COUNT(*) AS n FROM users"))[0].n, 0)
```
- [ ] **Step 2:** Jalankan → gagal (modul belum ada).
- [ ] **Step 3:** Tulis skrip: SQLite dibuka `readOnly`; satu koneksi mysql2 dengan `beginTransaction`; hanya tabel yang ada di tujuan, kecuali `schema_version`; `Uint8Array` → `Buffer`; jumlah baris dibandingkan sebelum `commit`; galat → `rollback` dengan nama tabel.
- [ ] **Step 4:** Cek lulus; semua cek lulus.
- [ ] **Step 5:** Pindahkan `server/dev.sqlite` (tidak dihapus), nyalakan server dengan `dev.env`, cocokkan jumlah baris dan buka daftar penerima lewat API (membuktikan NIK_KEY masih cocok).
- [ ] **Step 6:** Commit.
