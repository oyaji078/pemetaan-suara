// Cek aturan izin dan aksi: node src/store.check.ts
import assert from "node:assert/strict"
import { canManage, getState, inScope, login, logout, resetStore, saveUser, saveVotes, setActive, currentUser } from "./store.ts"
import { statsFor } from "./data.ts"

resetStore()
const by = (username: string) => getState().users.find((u) => u.username === username)!
const [sa, admin, koor] = [by("superadmin"), by("admin"), by("koordinator")]
const PANCOR = "ID5203070009"
const PRAYA = "ID5202010001" // Lombok Tengah

// --- izin wilayah ---
assert.ok(inScope(sa, PRAYA))
assert.ok(inScope(admin, PANCOR) && !inScope(admin, PRAYA)) // admin Lombok Timur saja
assert.ok(inScope(koor, PANCOR) && !inScope(koor, "ID5203070010")) // hanya desa yang ditugaskan

// --- siapa mengelola siapa ---
assert.ok(canManage(sa, admin) && canManage(sa, koor))
assert.ok(!canManage(sa, sa) && !canManage(admin, admin)) // tidak mengelola diri sendiri
assert.ok(canManage(admin, koor) && !canManage(admin, sa) && !canManage(koor, admin))

// --- login ---
assert.ok(login("admin", "salah")) // ada pesan galat
assert.equal(login("Admin", "admin123"), null)
assert.equal(currentUser()?.username, "admin")
logout()
assert.equal(currentUser(), null)

// --- koordinator mengisi data suara ---
assert.equal(saveVotes(koor, PANCOR, 1000, 400), null)
assert.equal(statsFor(PANCOR)!.votes, 400) // peta/ringkasan ikut berubah
assert.ok(saveVotes(koor, "ID5203070010", 10, 5)) // di luar desanya → ditolak
assert.ok(saveVotes(koor, PANCOR, 10, 11)) // suara > KK
assert.ok(saveVotes(koor, PANCOR, -1, 0)) // negatif
assert.ok(saveVotes(koor, PANCOR, 1.5, 1)) // bukan bilangan bulat
assert.equal(statsFor(PANCOR)!.kk, 1000) // yang ditolak tidak mengubah data

// --- admin membuat koordinator ---
const baru = { nama: "Koordinator Baru", username: "koorbaru", password: "rahasia1", role: "koordinator" as const, scope: ["ID5203070010"] }
assert.equal(saveUser(admin, baru), null)
assert.ok(saveUser(admin, { ...baru, username: "koorbaru" })) // nama pengguna kembar
assert.ok(saveUser(admin, { ...baru, username: "lain1", scope: [PRAYA] })) // desa di luar kabupaten admin
assert.ok(saveUser(admin, { ...baru, username: "lain2", role: "admin", scope: ["ID5203"] })) // admin tak boleh buat admin
assert.ok(saveUser(admin, { ...baru, username: "lain3", password: "abc" })) // sandi terlalu pendek
assert.equal(login("koorbaru", "rahasia1"), null)
logout()

// --- menonaktifkan ---
const baruUser = by("koorbaru")
assert.equal(setActive(admin, baruUser.id, false), null)
assert.ok(login("koorbaru", "rahasia1")) // akun nonaktif tidak bisa masuk
assert.ok(setActive(admin, sa.id, false)) // admin tak boleh menonaktifkan superadmin
assert.ok(setActive(sa, sa.id, false)) // dan superadmin terakhir tak boleh menonaktifkan dirinya

// --- superadmin membuat admin ---
assert.equal(saveUser(sa, { nama: "Admin Tengah", username: "admintengah", password: "rahasia2", role: "admin", scope: ["ID5202"] }), null)

resetStore()
console.log("OK — aturan izin dan aksi store")
