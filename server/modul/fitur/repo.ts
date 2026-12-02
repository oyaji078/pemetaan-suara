import type { MySql2Database } from "drizzle-orm/mysql2"
import * as skema from "../../core/schema.ts"
import { fitur } from "../../core/schema.ts"

export class FiturRepo {
  orm: MySql2Database<typeof skema>
  constructor(orm: MySql2Database<typeof skema>) {
    this.orm = orm
  }
  semua() {
    return this.orm.select().from(fitur)
  }
  async simpan(baris: typeof fitur.$inferInsert) {
    await this.orm.insert(fitur).values(baris).onDuplicateKeyUpdate({ set: { aktif: baris.aktif, diubah: baris.diubah, oleh: baris.oleh } })
  }
}
