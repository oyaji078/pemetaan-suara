# Rencana peningkatan Jejak Suara (peta jalan)

Status: **urutan, MySQL untuk pengembangan, dan daftar enkripsi disetujui (2026-12-02)**. **Semua tahap selesai dibangun 2026-12-03** (lihat [rencana kerja](../plans/2026-12-03-selesaikan-semua-tahap.md)); bagian "Kondisi sekarang" di bawah adalah keadaan sebelumnya.
Ini beberapa pekerjaan terpisah. Yang disetujui sekarang cukup urutannya; tiap tahap dirancang rinci tersendiri sebelum dikerjakan.

## Tujuan

Satu tempat data yang aman untuk penerima beasiswa, relawan/pendukung, dan kunjungan: mudah diisi (impor bebas format, foto KTP massal), mudah dicari dan diunduh, menghasilkan laporan untuk rapat pimpinan, dan mudah dikembangkan.

## Hal yang perlu Anda ketahui dulu

1. **NIK hanya menyimpan wilayah sampai kecamatan**, ditambah tanggal lahir dan jenis kelamin. Desa, RT/RW, SLS, nama, dan alamat tidak ada di NIK; harus datang dari kolom berkas, teks KTP, atau diisi manual.
2. Kecamatan di NIK adalah tempat NIK pertama diterbitkan. Orang yang sudah pindah tetap membawa kode lama.
3. **Enkripsi melindungi database yang bocor, bukan server yang dibobol.** Aplikasi memegang kuncinya, jadi siapa pun yang menguasai server beserta kunci bisa membaca data. Berkas Excel/PDF yang sudah diunduh juga tidak terenkripsi.
4. **Kunci `NIK_KEY` hilang = NIK dan berkas tidak bisa dibaca lagi.** Simpan terpisah dari cadangan.
5. ISO 27001 adalah sertifikasi organisasi. Aplikasi bisa menerapkan kontrolnya, tetapi tidak bisa "menjadi ISO" lewat kode saja.

## Kondisi sekarang

| Permintaan | Sudah ada | Belum ada |
|---|---|---|
| Impor bebas format | Kolom dikenali dari judul atau isi, termasuk berkas tanpa judul; duplikat ditolak | Memilih baris tertentu untuk diimpor |
| Data wilayah lain | Ditandai oranye (pengirim) dan biru (pemilik wilayah) | |
| Duplikat | NIK sama ditolak per jenis; orang yang sama boleh ada di beasiswa dan relawan | |
| Enkripsi | NIK, No. KK, foto KTP/KK/dokumen | Nama, alamat, HP, tanggal lahir, foto profil masih teks biasa |
| Peran | superadmin, admin kab/kota, korcam, kordes, pengamat | Peran pimpinan (pengamat sekarang tanpa izin apa pun) |
| Keamanan akun | Kunci setelah 5 salah, sesi bisa dicabut, log aktivitas | Verifikasi dua langkah (2FA) |
| Foto KTP massal | Dibaca di browser, ada progres dan estimasi | Foto tidak disimpan; keluar = pekerjaan hilang |
| Publik | Peta dan daftar wilayah tanpa data | Halaman penerima beasiswa |
| Linimasa | Perlu login; tab "Linimasa" di peta; bawaannya hanya hari terakhir | Tampilan semua riwayat yang jelas |
| Laporan | Grafik di Beranda | Halaman laporan, PDF, feature flag, Bank Data |
| Drizzle | Terpasang, baru dipakai satu kueri | Sekitar 110 kueri masih SQL mentah |

## Urutan yang diusulkan

| Tahap | Isi | Alasan urutan |
|---|---|---|
| 1. Fondasi | Drizzle, lapisan kode, tabel wilayah, feature flag, enkripsi kolom tambahan | Fitur berikutnya menulis kueri dan data di atasnya; kalau belakangan, dikerjakan dua kali |
| 2. Foto KTP | Unggah tersimpan dulu, antrean di latar belakang, progres, estimasi, halaman periksa | Mencegah pekerjaan hilang |
| 3. Bank Data | Semua jenis data dalam tampilan seperti Excel, pilih kolom, filter, unduh Excel/PDF, impor pilih baris | Butuh tahap 1 dan 2 |
| 4. Pimpinan dan laporan | Peran pimpinan, laporan bergrafik per periode dan wilayah, cetak PDF untuk rapat | Butuh data dan kueri yang rapi |
| 5. Publik dan Linimasa | Halaman beasiswa publik, Linimasa yang jelas | Berdiri sendiri; bisa dimajukan kalau mendesak |
| 6. Pengerasan | 2FA, cadangan terjadwal, hapus otomatis isi Sampah, uji penetrasi | Sebelum dipakai luas dengan data asli |

## Rancangan singkat per tahap

### 1. Fondasi
- Struktur per domain: `server/modules/<domain>/` berisi `routes` (HTTP), `service` (aturan), `repo` (Drizzle). Kelas dipakai hanya bila memang menyimpan keadaan. Fitur baru = folder baru.
- Pindah per modul, dijaga tes yang sudah ada, bukan tulis ulang sekaligus.
- Tabel wilayah (kabupaten, kecamatan, desa, SLS) supaya laporan bisa menggabungkan data. SLS tidak bisa ditebak dari NIK atau RT/RW; dipilih manual.
- Feature flag: tabel di database, halaman khusus superadmin, ditegakkan di server.

Pilihan database untuk pengembangan:

| Pilihan | Untung | Rugi |
|---|---|---|
| **MySQL di mana saja (usul)** | Satu skema Drizzle, sama dengan produksi | Perlu Docker saat mengembangkan; data dev SQLite harus dipindah |
| SQLite untuk dev, MySQL produksi | Ringan | Dua skema yang harus dijaga sama |

Pilihan enkripsi:

| Pilihan | Untung | Rugi |
|---|---|---|
| **NIK, KK, berkas + HP, alamat, tanggal lahir, foto profil (usul)** | Data paling peka tidak terbaca bila database bocor | HP dan alamat tidak bisa dicari sebagian |
| Semua termasuk nama | Paling tertutup | Cari dan urut nama hilang; Bank Data jadi sulit dipakai |
| Seperti sekarang + enkripsi disk di hosting | Tanpa perubahan | Dump database memperlihatkan nama, alamat, HP |

### 2. Foto KTP di latar belakang

| Pilihan | Untung | Rugi |
|---|---|---|
| **Server yang membaca (usul)** | Tetap jalan walau aplikasi ditutup | Membebani server; perlu pustaka pengolah gambar baru; kemampuan hosting harus dicek |
| Browser yang membaca, foto tetap disimpan | Server ringan | Berhenti saat ditutup, lanjut saat dibuka lagi |

Alur: unggah semua foto (terenkripsi) → antrean → baca bertahap → hasil menunggu diperiksa manusia → simpan. Ketepatan pembacaan baru diuji pada foto buatan; **perlu uji dengan foto KTP asli** (silau, hologram).

### 3. Bank Data
- Hak lihat mengikuti wilayah akun. NIK tetap disamarkan.
- Unduhan mengikuti aturan ekspor yang sudah ada (superadmin langsung, lainnya perlu persetujuan, dibatasi, tercatat). Tanpa ini Bank Data menjadi pintu belakang.
- Isi unduhan: semua, hasil filter, atau baris terpilih, disertai lembar keterangan (siapa, kapan, filter apa).

### 4. Peran dan laporan

| Peran | Wilayah | Boleh |
|---|---|---|
| Superadmin | Semua | Semua, termasuk feature flag |
| Admin | Kabupaten/kota | Input, kelola, akun di bawahnya, setujui unduhan |
| Korcam | Kecamatan | Input, kelola, akun kordes, ajukan unduhan |
| Kordes | Desa | Input, ajukan unduhan |
| Pimpinan (baru) | Ditentukan saat dibuat | Hanya baca laporan dan cetak; tanpa NIK, HP, alamat |
| Publik | | Peta dan halaman beasiswa |

Laporan bergrafik untuk relawan/pendukung dan kunjungan: pertumbuhan, sebaran per wilayah, desa yang belum dikunjungi, kinerja penginput. Beasiswa cukup daftar dan hitungan sederhana, tanpa grafik.

### 5. Publik dan Linimasa
Penerima beasiswa banyak yang anak-anak, dan UU 27/2022 (Pelindungan Data Pribadi) mengatur data anak secara khusus. **Usul:** publik melihat jumlah per kecamatan, jenjang, program, dan tahun; nama hanya tampil bila ada persetujuan yang dicatat (orang tua/wali untuk anak). NIK, HP, alamat, tanggal lahir, foto tidak pernah tampil. Sebaiknya dipastikan ke orang yang paham hukumnya.

Linimasa: bawaan menampilkan semua kunjungan, daftar bertanggal di samping peta, panel tidak menutupi legenda.

## Data relawan: wajib dan tidak wajib

| | Kolom |
|---|---|
| Wajib sekarang | NIK sah, nama, desa |
| Usul tambahan wajib | No. HP (relawan harus bisa dihubungi). Di impor boleh kosong, ditandai "Belum lengkap" |
| Usul baru | Persetujuan datanya disimpan (ya/tidak, tanggal) |
| Tidak wajib | No. KK, alamat, RT, RW, foto, media sosial, catatan |

No. KK sebaiknya hanya diminta bila ada kegunaannya; data yang tidak disimpan tidak bisa bocor.

## Menu yang disarankan
Bank Data · Antrean KTP · Laporan · Fitur (superadmin) · Perlu diperiksa (data belum lengkap dan mirip ganda).

## Bukan tujuan
Aplikasi ponsel terpisah, microservice, dan pergantian React/Hono tidak diusulkan.

## Masalah kecil yang belum diperbaiki
- Judul halaman "Pengaturan" tidak sama dengan menu "Master data"; halaman itu juga menampilkan perintah terminal untuk pengembang.
- Teks filter "Semua kabupaten/kota" terpotong; menu "Bantuan" perlu digulir pada layar setinggi 768px.
- Pratinjau foto dibuat ulang setiap kali layar diperbarui.
- Belum diuji: Scan KTP dengan foto, impor sampai tersimpan, alur hapus, ubah kontak, buat akun sampai selesai, peran selain superadmin.
