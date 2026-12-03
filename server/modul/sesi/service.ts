// Masuk, sesi, dan ganti sandi. Penguncian akun disimpan di database.
import { checkPassword } from "../../../shared/username.ts"
import type { User } from "../../../shared/perm.ts"
import type { AuditOpts, Who } from "../../core/audit.ts"
import { cekTotp, hashPassword, newToken, rahasiaTotp, tokenHash, verifyPassword } from "../../auth.ts"
import { antrean } from "../../core/antre.ts"
import { gagal, type Gagal } from "../../core/hasil.ts"
import { kedaluwarsa, toUser } from "../../users.ts"
import type { SesiRepo } from "./repo.ts"

export const WEEK = 7 * 24 * 3600
const IDLE_MS = 8 * 3600_000 // sesi mati bila 8 jam tanpa aktivitas (klien keluar sendiri setelah 30 menit)
const LOCK_AFTER = 5
const LOCK_MS = 15 * 60_000
// Dibandingkan dengan ini saat nama pengguna tak ada, supaya waktu respons tak membocorkan akun yang ada.
const DUMMY_HASH = "s1$00000000000000000000000000000000$0000000000000000000000000000000000000000000000000000000000000000"

export type GagalMasuk = Gagal & { extra: { kode: string; menit?: number } }
const tolak = (error: string, status: Gagal["status"] | 403, extra: GagalMasuk["extra"]): GagalMasuk => ({ error, status, extra })
export type Catat = (who: Who, aksi: string, o: AuditOpts) => Promise<void>
type Baris = NonNullable<Awaited<ReturnType<SesiRepo["userByUsername"]>>>
const kunciPesan = (sampai: number) => `Akun dikunci karena terlalu banyak salah sandi atau kode. Coba lagi dalam ${Math.ceil((sampai - Date.now()) / 60_000)} menit.`

export class SesiService {
  repo: SesiRepo
  // shortcut: pembatas percobaan untuk nama pengguna yang TIDAK ada ada di memori satu proses (akun asli dikunci di database).
  unknownFails = new Map<string, { n: number; until: number }>()
  antre = antrean()
  constructor(repo: SesiRepo) {
    this.repo = repo
  }

  /** Pengguna dari token sesi, dengan pemeriksaan masa berlaku akun dan sesi menganggur. */
  async pengguna(token: string | undefined): Promise<User | null> {
    if (!token) return null
    const now = Date.now()
    const r = await this.repo.penggunaDariToken(tokenHash(token), now)
    if (!r || kedaluwarsa(r.user)) return null
    if (r.terakhir && now - r.terakhir > IDLE_MS) return null
    if (!r.terakhir || now - r.terakhir > 60_000) await this.repo.sentuh(tokenHash(token), now)
    return toUser(r.user)
  }

  /** Satu percobaan pada satu waktu per nama pengguna, jadi tebakan serentak tidak menyalip hitungan penguncian. */
  masuk(username: string, password: string, klien: { ua: string; ip: string }, catat: Catat, kode = "") {
    return this.antre(username, () => this.cobaMasuk(username, password, klien, catat, kode))
  }

  /** Sandi atau kode salah: dihitung; yang kelima mengunci akun 15 menit. */
  private async salah(row: Baris) {
    const now = Date.now()
    const n = (row.lockedUntil && row.lockedUntil <= now ? 0 : row.failed) + 1 // kunci yang sudah lewat = mulai hitung dari nol
    const kunci = n >= LOCK_AFTER
    await this.repo.ubahUser(row.id, { failed: kunci ? 0 : n, lockedUntil: kunci ? now + LOCK_MS : 0 })
    return kunci
  }

  private async cobaMasuk(username: string, password: string, klien: { ua: string; ip: string }, catat: Catat, kode: string): Promise<GagalMasuk | { token: string; mustChange: boolean }> {
    const row = await this.repo.userByUsername(username)
    const wilayah: string = row ? (JSON.parse(row.scope)[0] ?? "") : ""
    const who: Who = row ? { id: row.id, nama: row.nama, role: row.role } : { id: "", nama: username.slice(0, 60), role: "" }

    if (!row) {
      const lock = this.unknownFails.get(username)
      if (lock && lock.n >= LOCK_AFTER && lock.until > Date.now()) return tolak("Terlalu banyak percobaan. Coba lagi beberapa menit lagi.", 429, { kode: "terkunci" })
      await verifyPassword(password, DUMMY_HASH)
      if (this.unknownFails.size > 10_000) this.unknownFails.clear()
      this.unknownFails.set(username, { n: (lock && lock.until > Date.now() ? lock.n : 0) + 1, until: Date.now() + LOCK_MS })
      await catat(who, "login.gagal", { jenis: "akun" })
      return tolak("Nama pengguna atau kata sandi salah.", 401, { kode: "salah" })
    }

    // Penguncian dicek SEBELUM sandi, jadi sandi yang benar pun tak membuka akun yang sedang dikunci.
    const now = Date.now()
    const sasaran = { jenis: "akun", id: row.id, wilayah }
    if (row.lockedUntil > now) {
      const menit = Math.ceil((row.lockedUntil - now) / 60_000)
      await catat(who, "login.terkunci", sasaran)
      return tolak(`Akun dikunci karena terlalu banyak salah sandi. Coba lagi dalam ${menit} menit, atau minta atasan membuka kuncinya.`, 429, { kode: "terkunci", menit })
    }
    const gagalHitung = async (pesan: string) => {
      const kunci = await this.salah(row)
      await catat(who, kunci ? "login.terkunci" : "login.gagal", sasaran)
      return kunci ? tolak("Terlalu banyak salah sandi. Akun dikunci 15 menit.", 429, { kode: "terkunci", menit: 15 }) : tolak(pesan, 401, { kode: "salah" })
    }
    if (!(await verifyPassword(password, row.passHash))) return gagalHitung("Nama pengguna atau kata sandi salah.")
    if (!row.aktif) return tolak("Akun ini dinonaktifkan. Hubungi atasan Anda.", 403, { kode: "nonaktif" })
    if (kedaluwarsa(row)) return tolak("Masa berlaku akun ini sudah habis. Hubungi atasan Anda.", 403, { kode: "kedaluwarsa" })
    if (row.totp) {
      if (!kode) return tolak("Masukkan kode 6 angka dari aplikasi autentikator.", 401, { kode: "butuh-otp" })
      const langkah = cekTotp(this.repo.bukaTeks(row.totp), kode)
      if (!langkah || langkah <= row.totpPakai) return gagalHitung("Kode autentikator salah atau sudah dipakai.")
      await this.repo.ubahUser(row.id, { totpPakai: langkah })
    }

    const token = newToken()
    await this.repo.ubahUser(row.id, { failed: 0, lockedUntil: 0, lastLogin: new Date().toISOString() })
    await this.repo.buka({ tokenHash: tokenHash(token), userId: row.id, expiresAt: now + WEEK * 1000, createdAt: now, lastSeen: now, ua: klien.ua, ip: klien.ip })
    await catat(who, "login.ok", sasaran)
    return { token, mustChange: !!row.mustChange }
  }

  keluar(token: string) {
    return this.repo.tutup(tokenHash(token))
  }

  /** Ganti kata sandi sendiri (juga untuk sandi sementara). Sesi di perangkat lain diputus. */
  async gantiSandi(me: User, lama: string, baru: string, token: string): Promise<Gagal | { ok: true }> {
    const row = await this.repo.userById(me.id)
    if (!(await verifyPassword(lama, row.passHash))) return gagal("Kata sandi lama salah.")
    const salah = checkPassword(baru, me.username)
    if (salah) return gagal(salah)
    if (baru === lama) return gagal("Kata sandi baru harus berbeda dari yang lama.")
    await this.repo.ubahUser(me.id, { passHash: await hashPassword(baru), mustChange: 0 })
    await this.repo.tutupLain(me.id, tokenHash(token))
    return { ok: true }
  }

  // ---- verifikasi dua langkah milik sendiri ----
  async statusDua(me: User) {
    return { aktif: !!(await this.repo.userById(me.id)).totp }
  }
  /** Sandi/kode diperiksa satu per satu dan dihitung seperti salah masuk, jadi sesi curian tak bisa menebak sepuasnya. */
  private denganAkun<T>(me: User, kerja: (row: Baris) => Promise<T | Gagal>) {
    return this.antre<T | Gagal>(me.username, async () => {
      const row = await this.repo.userById(me.id)
      return row.lockedUntil > Date.now() ? gagal(kunciPesan(row.lockedUntil), 429) : kerja(row)
    })
  }
  mulaiDua(me: User, sandi: string) {
    return this.denganAkun(me, async (row) => {
      if (row.totp) return gagal("Verifikasi dua langkah sudah aktif.", 409)
      if (!(await verifyPassword(sandi, row.passHash))) return (await this.salah(row), gagal("Kata sandi salah."))
      const rahasia = rahasiaTotp()
      await this.repo.ubahUser(me.id, { totpCalon: this.repo.segel(rahasia) })
      return { rahasia, uri: `otpauth://totp/Jejak%20Suara:${encodeURIComponent(me.username)}?secret=${rahasia}&issuer=Jejak%20Suara` }
    })
  }
  aktifkanDua(me: User, kode: string, token: string) {
    return this.denganAkun(me, async (row) => {
      if (!row.totpCalon) return gagal("Mulai pendaftaran dulu.")
      const langkah = cekTotp(this.repo.bukaTeks(row.totpCalon), kode)
      if (!langkah) return (await this.salah(row), gagal("Kode tidak cocok. Periksa jam ponsel Anda."))
      await this.repo.ubahUser(me.id, { totp: row.totpCalon, totpCalon: "", totpPakai: langkah, failed: 0 })
      await this.repo.tutupLain(me.id, tokenHash(token))
      return { ok: true as const }
    })
  }
  matikanDua(me: User, sandi: string, kode: string) {
    return this.denganAkun(me, async (row) => {
      if (!row.totp) return gagal("Verifikasi dua langkah tidak aktif.", 409)
      if (!(await verifyPassword(sandi, row.passHash)) || !cekTotp(this.repo.bukaTeks(row.totp), kode)) return (await this.salah(row), gagal("Kata sandi atau kode salah."))
      await this.repo.ubahUser(me.id, { totp: "", totpCalon: "", totpPakai: 0, failed: 0 })
      return { ok: true as const }
    })
  }

  async daftar(me: User, token: string) {
    const ini = tokenHash(token)
    const rows = await this.repo.aktif(me.id, Date.now())
    return { rows: rows.map((r) => ({ id: r.tokenHash.slice(0, 16), dibuat: r.createdAt, terakhir: r.lastSeen, ua: r.ua, ip: r.ip, ini: r.tokenHash === ini })) }
  }
  async cabut(me: User, id: string): Promise<Gagal | { ok: true }> {
    if (!/^[0-9a-f]{16}$/.test(id)) return gagal("Sesi tidak valid.")
    await this.repo.tutupBerawalan(me.id, id)
    return { ok: true }
  }
  keluarLain(me: User, token: string) {
    return this.repo.tutupLain(me.id, tokenHash(token))
  }
}
