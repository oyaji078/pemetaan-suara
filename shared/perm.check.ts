// Aturan izin dan wilayah murni: node shared/perm.check.ts   (aksi lewat API diuji di server/app.check.ts)
import assert from "node:assert/strict"
import { ALL_IZIN, ROLES, can, canManage, grantable, inScope, rolesCreatableBy, scopeOk, type Role, type User } from "./perm.ts"

const user = (id: string, role: Role, scope: string[], o: Partial<User> = {}): User => ({
  id, nama: id, username: id, role, scope, aktif: true, hp: "", expires_at: "", must_change: false, last_login: "", izin_tambah: [], izin_cabut: [], ...o,
})
const sa = user("sa", "superadmin", [])
const admin = user("admin", "admin", ["ID5203"]) // Lombok Timur
const adminLT = user("adminTengah", "admin", ["ID5202"]) // Lombok Tengah
const kec = user("kec", "koor_kec", ["ID5203070"]) // Selong
const kecLain = user("kec2", "koor_kec", ["ID5203090"]) // Aikmel
const desa = user("desa", "koor_desa", ["ID5203070009", "ID5203070008"]) // Pancor + Rakam
const amat = user("amat", "pengamat", ["ID5203"])
const PANCOR = "ID5203070009"
const SEKARTEJA = "ID5203070010"
const PRAYA = "ID5202010002" // Lombok Tengah

// --- wilayah = awalan kode, untuk semua tingkat ---
assert.ok(inScope(sa, PRAYA))
assert.ok(inScope(admin, PANCOR) && !inScope(admin, PRAYA)) // kabupaten
assert.ok(inScope(kec, PANCOR) && inScope(kec, SEKARTEJA) && !inScope(kec, "ID5203090001")) // satu kecamatan penuh
assert.ok(inScope(desa, PANCOR) && !inScope(desa, SEKARTEJA)) // hanya desa yang ditugaskan
assert.ok(inScope(amat, SEKARTEJA) && !inScope(amat, PRAYA))
assert.ok(!inScope(user("kosong", "koor_desa", []), PANCOR)) // tanpa wilayah = tak ke mana pun

// --- siapa boleh membuat peran apa ---
assert.deepEqual(rolesCreatableBy(sa), ["admin", "koor_kec", "koor_desa", "pengamat", "pimpinan"])
assert.deepEqual(rolesCreatableBy(admin), ["koor_kec", "koor_desa", "pengamat", "pimpinan"])
assert.deepEqual(rolesCreatableBy(kec), ["koor_desa"])
assert.deepEqual(rolesCreatableBy(desa), [])
assert.deepEqual(rolesCreatableBy(amat), [])

// --- siapa mengelola siapa: tingkat lebih rendah DAN wilayahnya tercakup ---
const t = (role: Role, scope: string[]) => ({ id: "x", role, scope })
assert.ok(canManage(sa, admin) && canManage(sa, desa) && canManage(sa, amat))
assert.ok(!canManage(sa, sa) && !canManage(admin, admin) && !canManage(kec, kec)) // tak mengelola diri sendiri
assert.ok(!canManage(sa, user("sa2", "superadmin", []))) // superadmin tak bisa dikelola siapa pun
assert.ok(canManage(admin, kec) && canManage(admin, desa) && canManage(admin, amat))
assert.ok(!canManage(admin, adminLT) && !canManage(admin, sa)) // setingkat/di atas tidak
assert.ok(!canManage(admin, t("koor_kec", ["ID5202010"]))) // kecamatan di kabupaten lain
assert.ok(canManage(kec, desa)) // desa di dalam kecamatannya
assert.ok(!canManage(kecLain, desa)) // desa di kecamatan lain
assert.ok(!canManage(kec, t("koor_desa", ["ID5203070009", "ID5203090001"]))) // salah satu desa di luar kecamatannya
assert.ok(!canManage(kec, amat) && !canManage(kec, kecLain) && !canManage(desa, amat)) // kec hanya membuat desa
assert.ok(!canManage(desa, t("koor_desa", ["ID5203070009"]))) // desa tak mengelola siapa pun

// --- bentuk scope sesuai peran ---
assert.ok(scopeOk("superadmin", []) && !scopeOk("superadmin", ["ID5203"]))
assert.ok(scopeOk("admin", ["ID5203"]) && !scopeOk("admin", ["ID5203070"]) && !scopeOk("admin", []))
assert.ok(scopeOk("koor_kec", ["ID5203070", "ID5203090"]) && !scopeOk("koor_kec", ["ID5203070009"]))
assert.ok(scopeOk("koor_desa", [PANCOR]) && !scopeOk("koor_desa", ["ID5203070"]))
assert.ok(scopeOk("pengamat", ["ID5203", "ID5203070", PANCOR]) && !scopeOk("pengamat", ["XX5203"]))

// --- izin bawaan per peran ---
for (const i of ALL_IZIN) assert.ok(can(sa, i), i) // superadmin selalu punya semuanya
assert.ok(can(admin, "akun.kelola") && can(admin, "ekspor.setujui") && !can(admin, "ekspor.langsung") && !can(admin, "pengaturan") && !can(admin, "ekspor.pii"))
assert.ok(can(kec, "verifikasi") && can(kec, "akun.kelola") && !can(kec, "ekspor.setujui"))
assert.ok(can(desa, "tulis") && !can(desa, "verifikasi") && !can(desa, "akun.kelola") && !can(desa, "log.lihat"))
assert.ok(ROLES.every((r) => !can(user("x", r, []), "tulis") === (r === "pengamat" || r === "pimpinan")))
assert.ok(!can(amat, "nik.buka") && !can(amat, "tulis") && !can(amat, "ekspor.ajukan")) // pengamat benar-benar baca-saja

// --- izin per akun: tambah/cabut; superadmin tak bisa dicabut; yang bisa diberikan hanya yang dimiliki pemberi ---
assert.ok(can(user("d2", "koor_desa", [PANCOR], { izin_tambah: ["verifikasi"] }), "verifikasi"))
assert.ok(!can(user("d3", "koor_desa", [PANCOR], { izin_cabut: ["tulis"] }), "tulis"))
assert.ok(can(user("sa3", "superadmin", [], { izin_cabut: ["tulis"] }), "tulis"))
assert.ok(grantable(desa).every((i) => can(desa, i)) && !grantable(desa).includes("pengaturan"))
assert.ok(grantable(admin).includes("akun.kelola") && !grantable(admin).includes("ekspor.langsung"))

console.log("OK — aturan izin dan wilayah")
