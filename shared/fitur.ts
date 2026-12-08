// Daftar fitur yang bisa dinyalakan/dimatikan Superadmin. Statusnya di tabel `fitur`; server yang menegakkan, tombol hanya disembunyikan.
export const FITUR = [
  { kode: "scan_ktp", nama: "Pindai KTP", ket: "Membaca foto KTP (di perangkat maupun lewat Claude) dan menyimpan hasilnya.", bawaan: true },
  { kode: "impor_excel", nama: "Impor dari Excel", ket: "Memasukkan banyak data dari berkas Excel atau CSV beserta templat kolomnya.", bawaan: true },
  { kode: "halaman_publik", nama: "Halaman beasiswa publik", ket: "Siapa pun, tanpa masuk, melihat jumlah penerima beasiswa dan nama yang sudah disetujui untuk ditampilkan.", bawaan: false },
  { kode: "publik_foto", nama: "Foto dan rincian di halaman publik", ket: "Penerima yang menyetujui juga tampil dengan foto, kelas, jurusan, status, periode, dan nominal. Butuh Halaman beasiswa publik menyala.", bawaan: false },
  { kode: "laporan", nama: "Laporan", ket: "Halaman laporan bergrafik untuk rapat. Peran Pimpinan hanya bisa memakai halaman ini.", bawaan: false },
  { kode: "antrean_ktp", nama: "Antrean KTP", ket: "Unggah banyak foto KTP; server membacanya di latar belakang dan hasilnya menunggu diperiksa. Foto tersimpan tersandi paling lama 30 hari.", bawaan: false },
  { kode: "bank_data", nama: "Bank Data", ket: "Tabel semua data bergaya lembar kerja: pilih kolom, saring, pilih baris, lalu unduh Excel atau PDF mengikuti aturan ekspor.", bawaan: false },
  { kode: "hapus_otomatis", nama: "Hapus otomatis isi Sampah", ket: "Data yang sudah lebih dari 30 hari di Sampah dihapus PERMANEN beserta foto dan dokumennya, sekali sehari. Tidak bisa dibatalkan.", bawaan: false },
  { kode: "perlu_diperiksa", nama: "Perlu diperiksa", ket: "Menu berisi data yang mungkin ganda (nama dan tanggal lahir sama) serta jumlah data yang belum lengkap.", bawaan: false },
  { kode: "publik_semua", nama: "Semua penerima beasiswa tampil", ket: "Halaman publik menampilkan nama, sekolah, jenjang, program, tahun, dan kecamatan semua penerima aktif/lulus tanpa menunggu persetujuan. Foto dan rincian tetap butuh persetujuan.", bawaan: false },
  { kode: "publik_peta", nama: "Relawan dan kunjungan di peta pengunjung", ket: "Siapa pun, tanpa masuk, melihat jumlah relawan per desa dan RT beserta warnanya, serta tanggal dan desa yang dikunjungi. Tanpa nama, kontak, catatan, atau titik lokasi.", bawaan: false },
  { kode: "hubungi_admin", nama: "Tombol hubungi admin", ket: "Tombol pesan melayang di peta dan halaman beasiswa berisi saluran kontak (WhatsApp, Instagram, dll.) yang diisi di Master data.", bawaan: false },
] as const
export type KodeFitur = (typeof FITUR)[number]["kode"]
export type StatusFitur = Record<KodeFitur, boolean>
