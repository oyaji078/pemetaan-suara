/**
 * Menjalankan pekerjaan berkunci sama satu per satu, supaya batas berpola "hitung dulu, catat belakangan" tidak bisa disalip permintaan serentak.
 * shortcut: hanya berlaku di satu proses server; bila nanti dijalankan lebih dari satu, ganti dengan kunci baris di database.
 */
export function antrean() {
  const ekor = new Map<string, Promise<void>>()
  return <T>(kunci: string, kerja: () => Promise<T>): Promise<T> => {
    const hasil = (ekor.get(kunci) ?? Promise.resolve()).then(kerja)
    const selesai: Promise<void> = hasil.then(() => {}, () => {}).then(() => {
      if (ekor.get(kunci) === selesai) ekor.delete(kunci)
    })
    ekor.set(kunci, selesai)
    return hasil
  }
}
