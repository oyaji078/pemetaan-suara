import { Suspense, lazy, useSyncExternalStore } from "react"
import BilahUtama from "./components/BilahUtama"

// Tiap halaman dimuat hanya saat dibuka: halaman beasiswa tidak mengunduh peta (Leaflet), dan sebaliknya.
const PetaApp = lazy(() => import("./PetaApp"))
const AdminApp = lazy(() => import("./admin/AdminApp"))
const Publik = lazy(() => import("./Publik"))

const subscribeHash = (cb: () => void) => (addEventListener("hashchange", cb), () => removeEventListener("hashchange", cb))

export default function App() {
  const hash = useSyncExternalStore(subscribeHash, () => location.hash)
  if (hash === "#/masuk" || hash.startsWith("#/panel"))
    return (
      <Suspense fallback={<p className="ad-muted ad-loading">Memuat…</p>}>
        <AdminApp hash={hash} />
      </Suspense>
    )
  if (hash.startsWith("#/beasiswa"))
    return (
      <Suspense fallback={<p style={{ padding: 24 }}>Memuat…</p>}>
        <Publik hash={hash} />
      </Suspense>
    )
  return (
    // Bilah atas sudah tampil selagi peta diunduh, di tempat yang sama persis.
    <Suspense
      fallback={
        <div className="app-shell">
          <BilahUtama aktif="peta" awal={<span className="mobile-menu" />} />
        </div>
      }
    >
      <PetaApp />
    </Suspense>
  )
}
