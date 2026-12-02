/** Kegagalan dari service: pesan untuk pengguna dan kode HTTP-nya. */
export type Gagal = { error: string; status: 400 | 401 | 403 | 404 | 409 | 429 }
export const gagal = (error: string, status: Gagal["status"] = 400): Gagal => ({ error, status })
