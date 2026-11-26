import { refresh } from "./store"

/** Panggilan API untuk data per-halaman (daftar bertahap, detail). Galat jaringan menjadi status 0. */
export async function api<T = Record<string, any>>(method: string, path: string, body?: unknown): Promise<{ status: number; data: T & { error?: string | null } }> {
  try {
    const res = await fetch(path, { method, headers: { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) })
    const data = await res.json().catch(() => ({}))
    if (res.status === 401) refresh() // sesi habis: kembali ke halaman masuk
    return { status: res.status, data }
  } catch {
    return { status: 0, data: { error: "Tidak bisa terhubung ke server." } as T & { error: string } }
  }
}
