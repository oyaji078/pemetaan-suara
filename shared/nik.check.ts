// Jalankan: node shared/nik.check.ts   (NIK di bawah sintetis, bukan data orang)
import assert from "node:assert/strict";
import { maskNik, nikFromCell, parseNik } from "./nik.ts";
import wilayah from "./nik-wilayah.json" with { type: "json" };

const today = new Date(2026, 10, 26);
const ok = (s: string) => {
  const r = parseNik(s, today);
  assert.ok(r.ok, s);
  return r;
};

// laki-laki, Selong (520307), lahir 15-06-1995
const a = ok("5203071506950001");
assert.deepEqual([a.kab, a.kec, a.jk, a.lahir, a.usia], ["ID5203", "ID5203070", "L", "1995-06-15", 31]);
assert.deepEqual(a.warnings, []);

// perempuan: tanggal +40 (55 -> 15)
const b = ok("5203075506950001");
assert.deepEqual([b.jk, b.lahir], ["P", "1995-06-15"]);

// pivot tahun: 26 -> 2026, 27 -> 1927
assert.equal(ok("5271011501260001").lahir, "2026-01-15");
assert.equal(ok("5271011501270001").lahir, "1927-01-15");

// Mataram (527101 = Ampenan)
assert.equal(ok("5271011506950001").kec, "ID5271010");

// di luar NTB: tetap sah, tanpa wilayah, ada peringatan
const c = ok("3171011506950001");
assert.deepEqual([c.kab, c.kec], [null, null]);
assert.match(c.warnings[0], /Bukan NIK Nusa Tenggara Barat/);

// Lenek (520321) kecamatan baru, ada di BPS 2025_1
assert.equal(ok("5203211506950001").kec, "ID5203093");

// kode kecamatan yang tak ada -> peringatan, kab tetap terisi
const d = ok("5203991506950001");
assert.deepEqual([d.kab, d.kec], ["ID5203", null]);
assert.match(d.warnings[0], /tidak dikenal/);

// tidak sah
for (const bad of ["520307150695000", "52030715069500011", "52030715069500AB", "5203073102950001", "5203071506950000", "5203071513950001"])
  assert.equal(parseNik(bad, today).ok, false, bad);

// spasi dibuang
assert.ok(parseNik("5203 0715 0695 0001", today).ok);

// jumlah pemetaan: 10 kab, 117 kecamatan (BPS 2025_1) terpetakan unik
assert.equal(Object.keys(wilayah.kab).length, 10);
assert.equal(new Set(Object.values(wilayah.kec)).size, 117);

assert.equal(maskNik("5203071506950001"), "5203••••••••0001");

// sel Excel
assert.deepEqual(nikFromCell("5203071506950001"), { nik: "5203071506950001" });
assert.deepEqual(nikFromCell("'5203071506950001"), { nik: "5203071506950001" });
assert.deepEqual(nikFromCell(5203071506950000), { rusak: true });
assert.deepEqual(nikFromCell("5.20307E+15"), { rusak: true });
assert.deepEqual(nikFromCell("abc"), {});

console.log("OK nik");
