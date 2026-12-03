# Menyelesaikan semua tahap (rencana kerja)

Spec: [peta jalan](../specs/2026-12-02-rencana-peningkatan-design.md). Pemilik meminta (2026-12-03) semua tahap diselesaikan tanpa persetujuan per tahap; pilihan yang masih terbuka diambil sesuai usulan di peta jalan.

Aturan: lapisan routes → service → repo; fitur baru = baris di `shared/fitur.ts` (bawaan mati) + penolakan di server; satu commit per langkah dengan typecheck dan semua cek lulus; push hanya bila diminta.

## Urutan
- [x] A1 Garis batas wilayah terlihat di peta jalan dan citra satelit; favicon baru.
- [x] A2 Kolom `penerima.nik_asli` (teks biasa, diminta pemilik sebagai jaga-jaga; tidak pernah dikirim lewat API). Migrasi 11.
- [x] B1 Halaman publik `#/beasiswa` + `/api/publik/beasiswa`: hanya jumlah; nama hanya bila ada persetujuan (`setuju_publik`, diisi di formulir). Fitur `halaman_publik`.
- [x] B2 `scripts/data-dummy.mjs` (isi dan `--hapus`) di database dev.
- [ ] B3 Linimasa: bawaan semua kunjungan, daftar bertanggal di samping peta, tidak menutupi legenda.
- [x] C1 Peran `pimpinan`: hanya laporan (server menolak semua rute lain).
- [x] C2 Halaman Laporan: periode + wilayah, pertumbuhan, sebaran, desa belum dikunjungi, kinerja penginput; beasiswa hanya hitungan; cetak/PDF. Fitur `laporan`.
- [x] C3 Beranda khusus korcam, kordes, pimpinan: tata letak berbeda dari admin.
- [ ] D Antrean foto KTP di server (tesseract.js di Node, satu per satu): unggah tersimpan terenkripsi, progres, estimasi, halaman periksa. Fitur `antrean_ktp`.
- [ ] E Bank Data: semua jenis dalam tabel, pilih kolom, filter, pilih baris, unduh Excel/PDF mengikuti aturan ekspor; impor bisa memilih baris.
- [ ] F Pengerasan: 2FA TOTP, cadangan yang benar-benar menjalankan dump, hapus otomatis Sampah 30 hari (fitur bawaan mati), cek matriks peran.
- [ ] G Sisa lama: isian tempat lahir/dusun/email/NISN/jurusan; SLS tampil; judul Master data; filter terpotong; menu Bantuan; pratinjau foto; uji alur yang belum diuji.

## Tidak dikerjakan
Uji penetrasi pihak ketiga, uji OCR dengan foto KTP asli (butuh foto asli), tinjauan hukum UU 27/2022, HP wajib untuk relawan (masih usulan).
