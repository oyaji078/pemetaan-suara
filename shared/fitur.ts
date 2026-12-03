// Daftar fitur yang bisa dinyalakan/dimatikan Superadmin. Statusnya di tabel `fitur`; server yang menegakkan, tombol hanya disembunyikan.
export const FITUR = [
  { kode: "scan_ktp", nama: "Pindai KTP", ket: "Membaca foto KTP (di perangkat maupun lewat Claude) dan menyimpan hasilnya.", bawaan: true },
  { kode: "impor_excel", nama: "Impor dari Excel", ket: "Memasukkan banyak data dari berkas Excel atau CSV beserta templat kolomnya.", bawaan: true },
  { kode: "halaman_publik", nama: "Halaman beasiswa publik", ket: "Siapa pun, tanpa masuk, melihat jumlah penerima beasiswa dan nama yang sudah disetujui untuk ditampilkan.", bawaan: false },
  { kode: "laporan", nama: "Laporan", ket: "Halaman laporan bergrafik untuk rapat. Peran Pimpinan hanya bisa memakai halaman ini.", bawaan: false },
  { kode: "antrean_ktp", nama: "Antrean KTP", ket: "Unggah banyak foto KTP; server membacanya di latar belakang dan hasilnya menunggu diperiksa. Foto tersimpan tersandi paling lama 30 hari.", bawaan: false },
  { kode: "bank_data", nama: "Bank Data", ket: "Tabel semua data bergaya lembar kerja: pilih kolom, saring, pilih baris, lalu unduh Excel atau PDF mengikuti aturan ekspor.", bawaan: false },
  { kode: "hapus_otomatis", nama: "Hapus otomatis isi Sampah", ket: "Data yang sudah lebih dari 30 hari di Sampah dihapus PERMANEN beserta foto dan dokumennya, sekali sehari. Tidak bisa dibatalkan.", bawaan: false },
  { kode: "perlu_diperiksa", nama: "Perlu diperiksa", ket: "Menu berisi data yang mungkin ganda (nama dan tanggal lahir sama) serta jumlah data yang belum lengkap.", bawaan: false },
] as const
export type KodeFitur = (typeof FITUR)[number]["kode"]
export type StatusFitur = Record<KodeFitur, boolean>
