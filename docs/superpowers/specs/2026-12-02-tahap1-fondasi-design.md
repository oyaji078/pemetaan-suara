# Tahap 1: Fondasi (rancangan rinci)

Status: **disetujui dan selesai dikerjakan (2026-12-03)**. Induknya: [peta jalan](2026-12-02-rencana-peningkatan-design.md), yang sudah disetujui beserta MySQL untuk pengembangan dan daftar kolom yang dienkripsi.

## Tujuan
Menyiapkan lapisan data yang kuat sebelum Bank Data, antrean foto KTP, dan laporan dibangun di atasnya.

**Selesai bila:** semua kueri memakai Drizzle di lapisan repo; hanya MySQL; data pribadi di daftar enkripsi tidak terbaca di database; tabel wilayah terisi; superadmin bisa menyalakan dan mematikan fitur; semua cek lulus; data pengembangan berpindah tanpa baris hilang.

**Bukan tujuan:** tampilan baru (selain pilihan SLS dan halaman Fitur), Bank Data, laporan, peran pimpinan, 2FA.

## Temuan saat memeriksa kode
- `penerima_riwayat` menyimpan **alamat lama dan baru sebagai teks biasa**. Enkripsi kolom alamat saja tidak cukup.
- Tidak ada pencarian berdasarkan HP atau alamat (hanya nama, sekolah, NIK utuh), jadi enkripsi tidak menghilangkan pencarian apa pun.
- Penyimpanan data dan riwayatnya tidak dalam satu transaksi; bisa tersimpan setengah.
- Kode sekarang lulus di MySQL 8.4 (12 dari 12, memakai database sementara).
- Satu tes sesekali gagal karena ID acak memuat 16 digit. Sudah diperbaiki.

## Pendekatan yang dipertimbangkan
| Pendekatan | Untung | Rugi | |
|---|---|---|---|
| Pindah per modul | Setiap langkah lulus tes, bisa berhenti di tengah | Sementara ada dua gaya kueri | **dipilih** |
| Tulis ulang server sekaligus | Hasil langsung seragam | Lama tanpa umpan balik, risiko aturan izin hilang | |
| Drizzle hanya untuk fitur baru | Paling cepat | Dua gaya selamanya, enkripsi tersebar | |

Enkripsi ditulis eksplisit di repo, bukan disembunyikan di tipe kolom, supaya terlihat di mana data dibuka.

## 1. Hanya MySQL
- `compose.yaml`: MySQL 8 di `127.0.0.1:3318`, volume bernama, database `suarapeta_dev` dan `suarapeta_test`. Kontainer uji lama tidak disentuh.
- `DATABASE_URL` wajib; jalur SQLite di server dihapus. `server/dev.env` diperbarui.
- Cek server memakai `suarapeta_test` dan **menolak mengosongkan database yang namanya tidak berakhiran `_test`**.
- Akibat: `pnpm check` dan server butuh Docker menyala.
- `scripts/pindah-sqlite.mjs`: membaca SQLite tanpa mengubahnya, menolak bila tujuan tidak kosong, menyalin semua tabel, membandingkan jumlah baris, lalu menjalankan enkripsi.
- `server/dev.sqlite` dan cadangannya tetap berisi **teks biasa**; Anda yang memutuskan kapan dihapus.

## 2. Lapisan kode dan Drizzle
```
server/core/            db, schema, migrasi, kripto, audit
server/modul/<nama>/    routes.ts  (HTTP, siapa pemanggilnya)
                        service.ts (aturan dan izin, tanpa Hono)
                        repo.ts    (satu-satunya yang mengimpor Drizzle)
```
- Repo dan service berupa kelas yang menerima ketergantungannya lewat konstruktor (field ditulis eksplisit karena Node menjalankan `.ts` langsung).
- Urutan pindah: kunjungan, akun, berkas, ekspor, sesi, penerima (terbesar, terakhir).
- Alamat API dan bentuk jawabannya tidak berubah; tes lewat HTTP menjadi penjaga. Bagian tes yang mengintip SQL disesuaikan.
- Hanya pembangun kueri `select/insert/update/delete`, bukan API relasional Drizzle, supaya tetap jalan bila hosting memakai MariaDB.
- Migrasi tetap memakai sistem berversi yang ada (tidak menambah drizzle-kit). Satu cek membandingkan `schema.ts` dengan kolom asli di database.
- Transaksi untuk: simpan data + riwayat, ganti berkas, hapus permanen.
- Indeks ditambahkan: desa, kec, kab, jenis + deleted_at, updated_at, dan log audit.

## 3. Enkripsi
| Dienkripsi | Tetap terbaca |
|---|---|
| Sudah: NIK, No. KK, foto KTP/KK, dokumen | Nama, nama wali, desa, RT/RW, dusun |
| Baru: HP, HP wali, HP kontak desa, HP akun | Jenis kelamin, sekolah, NISN, kondisi, catatan |
| Baru: alamat, email, koordinat rumah | Media sosial, tempat lahir |
| Baru: tanggal lahir, foto profil | |

- Kunci diturunkan dari `NIK_KEY`, terpisah dari kunci NIK dan berkas. Nilai diawali `v1:` supaya migrasi aman diulang dan kunci bisa diganti kelak. Nilai kosong tetap kosong.
- Pemeriksaan "orang mirip" memakai sidik (HMAC) tanggal lahir. Statistik umur membuka tanggal lahir di server.
- Riwayat: alamat hanya dicatat "diubah"; nilai alamat lama yang sudah tersimpan dikosongkan.
- Foto profil dienkripsi tetapi tidak dicatat di log setiap kali tampil.
- **Sesudah ini, kehilangan `NIK_KEY` juga berarti kehilangan semua alamat, nomor HP, dan tanggal lahir.**
- Migrasi ini tidak bisa dibalik: cadangan wajib sebelum dijalankan pada data asli.

## 4. Tabel wilayah
- `wilayah(kode, tingkat, nama, induk)`: 10 kabupaten/kota, 117 kecamatan, 1.180 desa, 27.921 SLS, diisi dari berkas peta. Diperbarui saat peta diperbarui; kode lama tidak pernah dihapus.
- `penerima.sls` (boleh kosong): pilihan SLS di formulir setelah desa dipilih. Tidak ditebak otomatis.

## 5. Feature flag
- Daftar fitur ditulis di `shared/fitur.ts`; status di tabel `fitur`.
- Halaman **Fitur** khusus superadmin; setiap perubahan masuk log audit. Server menolak permintaan untuk fitur yang mati, tidak hanya menyembunyikan tombol.
- Awal: `scan_ktp` dan `impor_excel` (bawaan menyala). Fitur tahap berikutnya didaftarkan di sini dengan bawaan mati.

## Urutan kerja
1. Hanya MySQL dan pemindahan data.
2. Lapisan kode dan Drizzle, satu modul per langkah.
3. Enkripsi.
4. Tabel wilayah dan feature flag.

Setiap langkah berakhir dengan semua cek lulus dan satu commit.

## Diserahkan ke pelaksana
Nama berkas di dalam modul, lebar kolom hasil enkripsi, dan bentuk halaman Fitur mengikuti gaya yang sudah ada.

## Keputusan saya, tolong periksa
1. Email, koordinat rumah, HP kontak desa, dan HP akun ikut dienkripsi (tidak disebut di daftar yang Anda setujui).
2. Port 3318 dan kontainer baru.
3. Dua feature flag awal di atas.
4. Nama wali dan kondisi tetap tidak dienkripsi.
