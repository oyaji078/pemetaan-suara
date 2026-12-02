// Jalankan: node server/index.ts   (pengembangan: pnpm server:dev). Melayani /api dan folder dist/ (hasil `pnpm build`).
import { serve } from "@hono/node-server"
import { serveStatic } from "@hono/node-server/serve-static"
import { createApp } from "./app.ts"
import { migrate, openDb } from "./core/db.ts"
import { isiWilayah } from "./core/isi-wilayah.ts"
import { seed } from "./seed.ts"

const db = await openDb()
await migrate(db, { nikKey: process.env.NIK_KEY })
await seed(db)
await isiWilayah(db)

const app = createApp(db, { nikKey: process.env.NIK_KEY ?? "", anthropicKey: process.env.ANTHROPIC_API_KEY || undefined, ocrModel: process.env.OCR_MODEL || undefined })
app.use("*", serveStatic({ root: "./dist" }))
app.get("*", serveStatic({ path: "./dist/index.html" })) // rute memakai hash (#/panel), jadi satu index.html cukup

const port = Number(process.env.PORT ?? 8787)
serve({ fetch: app.fetch, port }, () => console.log(`server siap di http://localhost:${port}`))
