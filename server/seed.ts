import type { Role } from "../shared/perm.ts"
import { hashPassword } from "./auth.ts"
import type { Db } from "./core/db.ts"
import { users } from "./core/schema.ts"

async function addUser(db: Db, id: string, nama: string, username: string, password: string, role: Role, scope: string[], mustChange: boolean) {
  await db.orm.insert(users).values({ id, nama, username, passHash: await hashPassword(password), role, scope: JSON.stringify(scope), aktif: 1, mustChange: mustChange ? 1 : 0 })
}

/**
 * Hanya berjalan bila belum ada pengguna.
 * demo=true (SEED_DEMO=1, HANYA pengembangan): akun awal dengan sandi mudah, satu per peran, tanpa wajib ganti sandi, plus data contoh.
 * Selain itu: satu superadmin dari SUPERADMIN_PASSWORD yang WAJIB mengganti sandinya saat masuk pertama, tanpa data contoh.
 */
export async function seed(db: Db, demo = process.env.SEED_DEMO === "1") {
  if ((await db.orm.select({ id: users.id }).from(users).limit(1)).length) return
  if (demo) {
    await addUser(db, "u1", "Super Admin", "superadmin", "super123", "superadmin", [], false)
    await addUser(db, "u2", "Admin Lombok Timur", "admin", "admin123", "admin", ["ID5203"], false)
    await addUser(db, "u3", "Koordinator Kec. Selong", "kec.selong", "selong123", "koor_kec", ["ID5203070"], false)
    await addUser(db, "u4", "Koordinator Pancor", "desa.pancor", "pancor123", "koor_desa", ["ID5203070009", "ID5203070008"], false)
    await addUser(db, "u5", "Pengamat Lombok Timur", "pengamat", "lihat123", "pengamat", ["ID5203"], false)
    return
  }
  const pw = process.env.SUPERADMIN_PASSWORD ?? ""
  if (pw.length < 10) throw new Error("Belum ada pengguna: set SUPERADMIN_PASSWORD (minimal 10 karakter) untuk membuat superadmin pertama.")
  await addUser(db, "u1", "Super Admin", (process.env.SUPERADMIN_USERNAME ?? "superadmin").toLowerCase(), pw, "superadmin", [], true)
}
