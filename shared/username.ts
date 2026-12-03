// Username dan sandi awal otomatis (mudah dibaca/diketik), serta aturan sandi. Murni; acaknya disuntikkan agar bisa diuji.
import type { Role } from "./perm.ts"

export const slug = (s: string) =>
  s.toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "")

const PREFIX: Record<Role, string> = { superadmin: "super", admin: "admin", koor_kec: "kec", koor_desa: "desa", pengamat: "pengamat", pimpinan: "pimpinan" }

/** kec.selong, desa.pancor, admin.lombok-timur; bentrok → .2, .3 … `taken` berisi username yang sudah ada. */
export function usernameFor(role: Role, nama: string, taken: Set<string>) {
  const base = `${PREFIX[role]}.${slug(nama) || "akun"}`.slice(0, 50)
  let u = base
  for (let n = 2; taken.has(u); n++) u = `${base}.${n}`
  return u
}

// ±150 kata sederhana, mudah dilafalkan; sengaja BUKAN nama wilayah (mudah ditebak).
const WORDS = (
  "kuda buku meja kursi batu pasir hujan angin bulan bintang awan laut sungai gunung bukit lembah hutan padi jagung kopi teh gula garam " +
  "ayam bebek sapi kerbau kambing ikan burung kupu lebah semut katak kelinci rusa harimau gajah monyet kucing anjing " +
  "merah biru hijau kuning putih hitam jingga ungu coklat abu lampu pintu jendela atap lantai dapur kamar rumah sawah ladang kebun " +
  "pagi siang sore malam senin selasa rabu kamis jumat sabtu minggu api air tanah angin cahaya bunga daun akar buah apel jeruk " +
  "mangga pisang kelapa durian nanas tomat cabai bawang wortel terong kangkung bayam tahu tempe nasi roti susu madu " +
  "topi baju celana sepatu tas payung jam kunci peta kompas perahu sepeda kereta pesawat jembatan jalan taman pasar sekolah " +
  "pena kertas papan tinta layar radio piano gitar drum seruling bola raket layangan kelereng gasing congklak " +
  "mawar melati anggrek cempaka kamboja teratai cemara bambu rotan jati pinus beringin kenari pala cengkih vanili lada " +
  "elang merpati kutilang kenari camar bangau kakaktua kancil musang tupai landak kura belut udang kepiting cumi"
)
  .split(" ")
  .filter((w) => /^[a-z]{3,8}$/.test(w))
export const WORD_COUNT = WORDS.length

/** `kuda-4821`. `rand(n)` mengembalikan bilangan bulat acak 0..n-1 (di server: crypto.randomInt). */
export function makePassword(rand: (n: number) => number) {
  return `${WORDS[rand(WORDS.length)]}-${String(1000 + rand(9000))}`
}

const LEMAH = new Set(["password", "12345678", "123456789", "1234567890", "qwerty123", "abc12345", "admin123", "super123", "kata-sandi", "katasandi", "password1", "passw0rd", "11111111", "00000000", "qwertyui"])

/** null = boleh; selain itu pesan galat. */
export function checkPassword(pw: string, username = ""): string | null {
  if (pw.length < 8) return "Kata sandi minimal 8 karakter."
  if (pw.length > 200) return "Kata sandi terlalu panjang."
  if (username && pw.toLowerCase().includes(username.toLowerCase())) return "Kata sandi tidak boleh memuat nama pengguna."
  if (LEMAH.has(pw.toLowerCase())) return "Kata sandi ini terlalu umum. Pilih yang lain."
  if (!/[a-zA-Z]/.test(pw) || !/\d/.test(pw)) return "Kata sandi harus memuat huruf dan angka."
  return null
}

/** 0 (lemah) .. 4 (kuat) untuk indikator; bukan pengganti checkPassword. */
export function strength(pw: string): number {
  let s = 0
  if (pw.length >= 8) s++
  if (pw.length >= 12) s++
  if (/[a-z]/.test(pw) && /[A-Z]/.test(pw)) s++
  if (/\d/.test(pw) && /[^a-zA-Z0-9]/.test(pw)) s++
  return checkPassword(pw) ? Math.min(s, 1) : Math.min(s, 4)
}
