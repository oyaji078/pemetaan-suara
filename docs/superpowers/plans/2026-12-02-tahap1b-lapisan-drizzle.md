# Tahap 1b: Lapisan kode dan Drizzle — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:executing-plans. Langkah memakai kotak centang.

**Goal:** Semua kueri server memakai Drizzle di lapisan repo, satu modul per langkah, tanpa mengubah API.

**Architecture:** `server/modul/<nama>/` = `routes.ts` (HTTP, audit) → `service.ts` (aturan dan izin) → `repo.ts` (Drizzle). `server/core/` untuk yang dipakai bersama.

**Tech Stack:** drizzle-orm 0.45 (mysql2), Hono.

**Spec:** [rancangan tahap 1](../specs/2026-12-02-tahap1-fondasi-design.md), bagian 2.

## Global Constraints
- Alamat API, bentuk jawaban, dan kode status tidak berubah; tes lewat HTTP di `server/app.check.ts` tidak dilonggarkan.
- Hanya pembangun kueri `select/insert/update/delete` (bukan `orm.query`), supaya jalan di MariaDB.
- Hanya `repo.ts` dan `core/` yang mengimpor `drizzle-orm`.
- Kelas menerima ketergantungan lewat konstruktor dengan field eksplisit (tanpa parameter property).
- Service tidak mengenal Hono; gagal dikembalikan sebagai `{ error, status }`.
- Galat Drizzle memuat parameter kueri (data pribadi): jangan pernah mencetak `message`-nya. Kode galat MySQL ada di `error.cause`.

## Review Focus
- Filter wilayah hilang atau jadi `undefined` → akun melihat data wilayah lain.
- Tulisan beruntun gagal di tengah → tidak boleh tersimpan setengah.
- `schema.ts` berbeda dari kolom asli → kueri gagal hanya saat dipakai.
- Duplikat NIK (modul penerima) harus tetap 409 walau galat dibungkus Drizzle.
- Daftar id kosong pada `inArray` → jawaban kosong, bukan galat.

## Interfaces bersama
- `server/core/scope.ts`: `dalamWilayah(me: User, kolom: AnyMySqlColumn): SQL` — superadmin `1=1`, tanpa wilayah `1=0`. Tidak pernah `undefined`.
- `server/core/hasil.ts`: `type Gagal = { error: string; status: 400 | 401 | 403 | 404 | 409 | 429 }`.

---

### Task 1: Kunjungan dan kontak (pola untuk modul lain)
**Files:** Create `server/core/{scope,hasil}.ts`, `server/modul/kunjungan/{repo,service,routes}.ts`; delete `server/kunjungan.ts`; modify `server/app.ts`, `server/app.check.ts`.

- [ ] Tes gagal dulu: (a) `kunjungan_penerima` diganti nama sementara → `POST /api/kunjungan` 500, jumlah kunjungan dan kontak tidak bertambah; (b) setiap tabel di `schema.ts` kolomnya sama dengan `information_schema`; (c) `routes.ts`/`service.ts` di `server/modul/` tidak mengimpor `drizzle-orm`.
- [ ] `node server/app.check.ts` gagal pada (a).
- [ ] Pindahkan modul; simpan kunjungan + kontak baru + tautan penerima dalam satu transaksi; hapus kunjungan dan hapus kontak juga.
- [ ] Semua cek lulus, `tsc --noEmit` bersih. Commit.

### Task 2–6: akun (+log), berkas, ekspor, sesi (`app.ts`), penerima
Pola Task 1, urutan ini. Tiap modul: tambah tes bila ada tulisan beruntun (ganti berkas, hapus permanen, simpan data + riwayat), pindah, cek, commit. Penerima terakhir: sesuaikan tes balapan yang mengintip SQL (suntikkan lewat repo).

### Task 7: Rapikan
Pindahkan `db`, `schema`, `migrate`, `nikcrypto`, `audit` ke `server/core/`; hapus `all`/`run` dari `Db` bila tak terpakai di luar migrasi; migrasi 8 menambah indeks (desa, kec, kab, jenis+deleted_at, updated_at, audit_log ts dan user_id); perbarui `AGENTS.md`.
