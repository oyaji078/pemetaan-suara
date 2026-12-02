import assert from "node:assert/strict"
import { newId, type IdPrefix } from "./id.ts"

const prefixes: IdPrefix[] = ["a", "b", "e", "g", "h", "k", "p", "u", "v"]
const ids = prefixes.flatMap((prefix) => Array.from({ length: 1000 }, () => newId(prefix)))

assert.ok(ids.every((id) => /^[a-z][0-9a-f]{32}$/.test(id)))
assert.equal(new Set(ids).size, ids.length)
console.log("OK — ID berbasis UUID kriptografis")
