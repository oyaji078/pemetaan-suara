// node shared/penerima.check.ts
import assert from "node:assert/strict"
import { kelengkapan, normalizeHp, normalizeKk, normalizeSosmed, normalizeTanggal } from "./penerima.ts"

assert.deepEqual(normalizeHp("+62 812-3456-7890"), { hp: "081234567890" })
assert.deepEqual(normalizeHp("6281234567890"), { hp: "081234567890" })
assert.deepEqual(normalizeHp("0812 3456 7890"), { hp: "081234567890" })
assert.deepEqual(normalizeHp("  "), { hp: "" }) // opsional
assert.ok("error" in normalizeHp("12345"))
assert.ok("error" in normalizeHp("08ABC12345678"))

assert.deepEqual(normalizeSosmed("instagram", "@nama.saya"), { url: "https://www.instagram.com/nama.saya" })
assert.deepEqual(normalizeSosmed("instagram", "nama.saya/"), { url: "https://www.instagram.com/nama.saya" })
assert.deepEqual(normalizeSosmed("tiktok", "@anak_desa"), { url: "https://www.tiktok.com/@anak_desa" })
assert.deepEqual(normalizeSosmed("facebook", "https://m.facebook.com/profile.php?id=1"), { url: "https://m.facebook.com/profile.php?id=1" })
assert.deepEqual(normalizeSosmed("facebook", ""), { url: "" })
// bukan milik platform / skema berbahaya / bukan akun
for (const bad of ["javascript:alert(1)", "https://evil.com/instagram.com", "https://instagram.com.evil.com/x", "data:text/html,x", "ftp://instagram.com/x", "a b", "@"])
  assert.ok("error" in normalizeSosmed("instagram", bad), bad)

assert.deepEqual(normalizeKk(" 5203 0715 0695 0001 "), { kk: "5203071506950001" })
assert.deepEqual(normalizeKk(""), { kk: "" })
for (const bad of ["123", "52030715069500012", "520307150695000a"]) assert.ok("error" in normalizeKk(bad), bad)
assert.deepEqual(normalizeTanggal("2026-02-28"), { tgl: "2026-02-28" })
for (const bad of ["2026-02-30", "26-1-1", "2026/01/01", "abc"]) assert.ok("error" in normalizeTanggal(bad), bad)

const k0 = kelengkapan({}, "beasiswa")
assert.deepEqual([k0.persen, k0.kurang.length], [0, 12])
const k1 = kelengkapan({ kk: "x", alamat: "x", rt: "1", rw: "1", hp: "08", sekolah: "x", jenjang: "SMA", kelas: "X", program: "p", tahun: 2026, wali: "w", hpWali: "08" }, "beasiswa")
assert.deepEqual([k1.persen, k1.kurang], [100, []])
assert.equal(kelengkapan({ alamat: "x", rt: "1", rw: "1" }, "pendukung").persen, 60) // 3 dari 5; sekolah tak dihitung untuk pendukung
assert.equal(kelengkapan({ tahun: 0 }, "pendukung").persen, 0) // tahun bukan isian pendukung

console.log("OK — aturan penerima")
