import { ROLE_LABEL, can, type User } from "../store"

type Topik = { judul: string; isi: string[]; tampil?: (u: User) => boolean }

const TOPIK: Topik[] = [
  { judul: "Warna baris di daftar data", isi: [
    "Oranye: data yang Anda kirim untuk wilayah lain. Tersimpan langsung di wilayah yang sesuai alamat KTP, tetapi hanya bisa Anda lihat dan tidak dihitung sebagai pekerjaan Anda.",
    "Biru: data yang dikirim akun wilayah lain untuk wilayah Anda. Langsung sah dan dihitung di wilayah Anda; Anda yang mengelolanya.",
    "Tanpa warna: data milik wilayah Anda sendiri. Tidak ada tahap verifikasi: begitu disimpan, data langsung sah." ] },
  { judul: "Menambah data (manual, scan KTP, Excel)", isi: [
    "Manual: menu Penerima beasiswa atau Relawan, tombol Tambah. Isi NIK dulu: jenis kelamin, tanggal lahir, umur, kabupaten, dan kecamatan dibaca otomatis dari NIK, jadi tidak diisi lagi.",
    "Scan KTP: pilih banyak foto sekaligus (sampai 100) atau seret ke kotak unggah. Foto dibaca di perangkat Anda. Yang terbaca yakin bisa disimpan sekaligus, yang ragu dibuka di form untuk diperiksa.",
    "Impor Excel: kolom dikenali otomatis dan bisa dikoreksi. Format kolom NIK harus Teks, bukan Angka, karena Excel membulatkan angka panjang." ] },
  { judul: "Foto, KTP, dan berkas", isi: [
    "Tab Foto & berkas di form: foto profil, foto KTP, Kartu Keluarga, dan sampai 5 dokumen. Foto dimampatkan otomatis di perangkat.",
    "Foto KTP, KK, dan dokumen disimpan terenkripsi; setiap kali dibuka tercatat di log. Foto profil tidak dienkripsi tetapi tetap hanya bisa dilihat akun berwenang." ] },
  { judul: "NIK dan No. KK", isi: [
    "NIK dan No. KK selalu tampil tersamar. Tombol Tampilkan membukanya sesaat (NIK kembali tersamar setelah 30 detik); setiap pembukaan tercatat siapa dan kapan, dan dibatasi 30 kali per jam." ] },
  { judul: "Menghapus dan memulihkan", isi: [
    "Hapus memindahkan data ke Sampah: tidak lagi dihitung di peta dan ringkasan, tetapi bisa dipulihkan dari filter Sampah. Hanya Superadmin yang bisa menghapus permanen.",
    "Akun tidak dihapus, hanya dinonaktifkan, supaya riwayat tetap utuh." ], tampil: (u) => can(u, "hapus") },
  { judul: "Membuat akun koordinator", isi: [
    "Menu Akun & peran, tombol Buat akun: pilih tingkat, wilayah (kabupaten, kecamatan, desa), lalu data. Nama pengguna dan kata sandi sementara dibuat otomatis dan hanya tampil sekali: salin, cetak, atau unduh Excel.",
    "Pemilik akun wajib mengganti kata sandi saat masuk pertama. Lupa kata sandi: atasan memakai Reset sandi untuk membuat yang sementara baru." ], tampil: (u) => can(u, "akun.kelola") },
  { judul: "Ekspor data", isi: [
    "Superadmin mengunduh langsung. Akun lain mengajukan dengan alasan; atasan menyetujui (bisa mencabut data pribadi). Berlaku 24 jam dan maksimal 2 kali unduh. Berkas berisi lembar Info unduhan dan tercatat atas nama pengunduh." ], tampil: (u) => can(u, "ekspor.ajukan") || can(u, "ekspor.langsung") },
  { judul: "Antrean KTP", isi: [
    "Menu Antrean KTP: pilih banyak foto sekaligus. Setelah unggahan selesai Anda boleh menutup aplikasi; server membaca satu per satu dan menampilkan perkiraan waktu.",
    "Setiap hasil diperiksa lewat Periksa dan simpan; fotonya otomatis menjadi berkas KTP data itu. Foto di antrean hanya bisa Anda buka dan dihapus setelah 30 hari." ], tampil: (u) => can(u, "tulis") },
  { judul: "Perlu diperiksa", tampil: (u) => can(u, "tulis"), isi: [
    "Mungkin ganda: nama dan tanggal lahir sama pada jenis data yang sama, di dalam wilayah Anda. Bila memang satu orang, hapus yang salah (masuk Sampah). Bila orang yang berbeda, tekan Bukan ganda.",
    "Belum lengkap: tombolnya membuka daftar dengan saringan Belum lengkap menyala.",
  ] },
  { judul: "Bank Data", isi: [
    "Semua isian dalam satu tabel. Pilih kolom, saring, centang baris, lalu unduh Excel atau PDF. Unduhan mengikuti aturan menu Ekspor data." ], tampil: (u) => u.role !== "pimpinan" },
  { judul: "Laporan", isi: [
    "Pilih periode dan wilayah, lalu Cetak / simpan PDF. Laporan hanya memuat angka dan nama akun penginput." ], tampil: (u) => can(u, "laporan.lihat") },
  { judul: "Halaman beasiswa publik", isi: [
    "Siapa pun bisa melihat jumlah penerima. Nama hanya tampil bila di formulir (tab Sekolah & beasiswa) dicentang bahwa yang bersangkutan, atau orang tua/walinya, setuju.",
    "Foto, kelas, jurusan, status, periode, dan nominal butuh centang kedua, dan fitur Foto dan rincian di halaman publik harus menyala. Foto diambil dari foto profil data itu." ], tampil: (u) => can(u, "tulis") },
  { judul: "Verifikasi dua langkah", isi: [
    "Menu Akun saya: siapkan dengan aplikasi autentikator di ponsel. Sesudah aktif, masuk memerlukan kata sandi dan kode 6 angka." ] },
  { judul: "Grafik di Beranda", isi: [
    "Data baru per hari, sebaran umur dan jenis kelamin (dari NIK), serta jumlah per kecamatan/desa/RT menurut cakupan akun Anda. Setiap grafik punya tombol Lihat sebagai tabel." ] },
]

export default function Bantuan({ user }: { user: User }) {
  return (
    <>
      <div className="ad-head">
        <div>
          <h1 className="ad-title">Bantuan</h1>
          <p className="ad-sub">Panduan singkat untuk peran {ROLE_LABEL[user.role]}.</p>
        </div>
      </div>
      <div className="ad-helplist">
        {TOPIK.filter((t) => !t.tampil || t.tampil(user)).map((t, i) => (
          <details key={t.judul} className="ad-details" open={i === 0}>
            <summary>{t.judul}</summary>
            <div>{t.isi.map((p) => <p key={p} className="ad-muted" style={{ fontSize: 14, color: "var(--ink-2)" }}>{p}</p>)}</div>
          </details>
        ))}
      </div>
    </>
  )
}
