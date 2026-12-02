import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes } from "node:crypto"

/**
 * NIK disimpan terenkripsi (AES-256-GCM) dan dicari lewat hash HMAC, jadi database yang bocor
 * tidak membuka NIK. Kunci: env NIK_KEY (acak, ≥32 karakter). Kunci hilang = NIK tak bisa dibaca lagi: cadangkan.
 */
export function nikCrypto(secret: string) {
  if (secret.length < 32) throw new Error("NIK_KEY wajib diisi, minimal 32 karakter acak.")
  const encKey = createHash("sha256").update("enc:" + secret).digest()
  const macKey = createHash("sha256").update("mac:" + secret).digest()
  const fileKey = createHash("sha256").update("file:" + secret).digest() // berkas (KTP/KK/dokumen) memakai kunci turunan sendiri
  const dataKey = createHash("sha256").update("data:" + secret).digest() // kolom data pribadi (HP, alamat, tanggal lahir, ...)
  const sidikKey = createHash("sha256").update("sidik:" + secret).digest()
  /** Nilai kolom: "v1:" + base64(iv | tag | isi). Kosong tetap kosong. */
  const segel = (text: string) => {
    if (text === "") return ""
    const iv = randomBytes(12)
    const c = createCipheriv("aes-256-gcm", dataKey, iv)
    const ct = Buffer.concat([c.update(text, "utf8"), c.final()])
    return "v1:" + Buffer.concat([iv, c.getAuthTag(), ct]).toString("base64")
  }
  const buka = (v: string) => {
    if (!v.startsWith("v1:")) return v
    const b = Buffer.from(v.slice(3), "base64")
    const d = createDecipheriv("aes-256-gcm", dataKey, b.subarray(0, 12))
    d.setAuthTag(b.subarray(12, 28))
    return Buffer.concat([d.update(b.subarray(28)), d.final()]).toString("utf8")
  }
  return {
    segel,
    buka,
    /** Benar hanya bila nilai ini memang hasil `segel` dengan kunci ini (bukan sekadar teks berawalan "v1:"). */
    tersegel(v: string) {
      if (!v.startsWith("v1:")) return false
      try {
        buka(v)
        return true
      } catch {
        return false
      }
    },
    /** Sidik untuk mencocokkan tanggal lahir tanpa menyimpannya terbaca. */
    sidik: (text: string) => createHmac("sha256", sidikKey).update(text).digest("hex"),
    encrypt(text: string) {
      const iv = randomBytes(12)
      const c = createCipheriv("aes-256-gcm", encKey, iv)
      const ct = Buffer.concat([c.update(text, "utf8"), c.final()])
      return Buffer.concat([iv, c.getAuthTag(), ct]).toString("base64")
    },
    decrypt(b64: string) {
      const b = Buffer.from(b64, "base64")
      const d = createDecipheriv("aes-256-gcm", encKey, b.subarray(0, 12))
      d.setAuthTag(b.subarray(12, 28))
      return Buffer.concat([d.update(b.subarray(28)), d.final()]).toString("utf8")
    },
    encryptBytes(data: Buffer) {
      const iv = randomBytes(12)
      const c = createCipheriv("aes-256-gcm", fileKey, iv)
      const ct = Buffer.concat([c.update(data), c.final()])
      return Buffer.concat([iv, c.getAuthTag(), ct])
    },
    decryptBytes(b: Buffer) {
      const d = createDecipheriv("aes-256-gcm", fileKey, b.subarray(0, 12))
      d.setAuthTag(b.subarray(12, 28))
      return Buffer.concat([d.update(b.subarray(28)), d.final()])
    },
    hash: (nik: string) => createHmac("sha256", macKey).update(nik).digest("hex"),
  }
}
export type NikCrypto = ReturnType<typeof nikCrypto>
