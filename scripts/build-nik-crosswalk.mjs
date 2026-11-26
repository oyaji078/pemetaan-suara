// Membangun shared/nik-wilayah.json: kode kecamatan NIK (Kemendagri, 6 digit) -> kode BPS di peta.
// Sumber Kemendagri: github.com/cahyadsn/wilayah (MIT), db/wilayah.sql. Pakai:
//   node scripts/build-nik-crosswalk.mjs <path/wilayah.sql>
// Pencocokan per nama di dalam kabupaten yang sama; yang tak cocok dicetak agar dipetakan manual di MANUAL.
import { readFileSync, writeFileSync } from "node:fs";

const MANUAL = {
  "520316": "ID5203081", // Suwela = Suela (beda ejaan)
};

const sql = readFileSync(process.argv[2], "utf8");
const norm = (s) =>
  s.toUpperCase().replace(/\b(KOTA|KABUPATEN|KAB)\b/g, "").replace(/[^A-Z0-9]/g, "");

const kemKab = {}; // "5201" -> nama
const kemKec = {}; // "520101" -> {kab, nama}
for (const m of sql.matchAll(/\('(52\.\d\d(?:\.\d\d)?)','((?:[^']|'')*)'\)/g)) {
  const parts = m[1].split(".");
  if (parts.length === 2) kemKab[parts.join("")] = m[2];
  else kemKec[parts.join("")] = { kab: parts[0] + parts[1], nama: m[2] };
}

const desa = JSON.parse(readFileSync("public/geo/desa-index.json", "utf8"));
const bpsKab = {};
const bpsKec = {};
for (const d of desa) {
  bpsKab[d.kab] = d.kabName;
  bpsKec[d.kec] = { kab: d.kab, nama: d.kecName };
}

const kab = {};
const bad = [];
for (const [k, nama] of Object.entries(kemKab)) {
  const id = "ID" + k;
  if (bpsKab[id] && norm(bpsKab[id]) === norm(nama)) kab[k] = id;
  else bad.push(`kab ${k} ${nama} <> ${bpsKab[id]}`);
}

const kec = {};
const usedBps = new Set();
for (const [k, v] of Object.entries(kemKec)) {
  const hit =
    MANUAL[k] ??
    Object.entries(bpsKec).find(([, b]) => b.kab === "ID" + v.kab && norm(b.nama) === norm(v.nama))?.[0];
  if (hit) {
    kec[k] = hit;
    usedBps.add(hit);
  } else bad.push(`kec ${k} ${v.nama} (${kemKab[v.kab]}) tak ketemu di BPS`);
}
for (const [id, b] of Object.entries(bpsKec))
  if (!usedBps.has(id)) bad.push(`BPS ${id} ${b.nama} (${b.kab}) belum dipetakan`);

writeFileSync("shared/nik-wilayah.json", JSON.stringify({ kab, kec }, null, 0) + "\n");
console.log(`kab ${Object.keys(kab).length}/${Object.keys(kemKab).length}, kec ${Object.keys(kec).length}/${Object.keys(kemKec).length}`);
if (bad.length) console.log("PERLU DICEK:\n" + bad.join("\n"));
