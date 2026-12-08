import { useEffect } from 'react'
import { ErrorBoundary } from './components/ErrorBoundary'
import { Header } from './components/Header'
import { Toast } from './components/Toast'
import { connectRealtime } from './lib/realtime'
import { Pos } from './screens/Pos'
import { useStore } from './store/useStore'

export function App() {
  const setBrowserOnline = useStore((s) => s.setBrowserOnline)
  const refreshQueue = useStore((s) => s.refreshQueue)
  const loadMenu = useStore((s) => s.loadMenu)
  const loadKitchen = useStore((s) => s.loadKitchen)
  const applyStock = useStore((s) => s.applyStock)
  const applyDish = useStore((s) => s.applyDish)
  const applyKitchen = useStore((s) => s.applyKitchen)

  useEffect(() => {
    const ready = useStore.persist.hasHydrated()
      ? Promise.resolve()
      : new Promise<void>((resolve) => useStore.persist.onFinishHydration(() => resolve()))
    void ready.then(() => Promise.all([loadMenu(), loadKitchen()]))
    void refreshQueue()
  }, [loadMenu, loadKitchen, refreshQueue])

  useEffect(() => {
    const on = () => setBrowserOnline(true)
    const off = () => setBrowserOnline(false)
    addEventListener('online', on)
    addEventListener('offline', off)
    return () => {
      removeEventListener('online', on)
      removeEventListener('offline', off)
    }
  }, [setBrowserOnline])

  useEffect(
    () => connectRealtime({ onStock: applyStock, onDish: applyDish, onKitchen: applyKitchen }),
    [applyStock, applyDish, applyKitchen],
  )

  return (
    <ErrorBoundary>
      <div className="app">
        <Header />
        <main>
          <Pos />
        </main>
      </div>
      <Toast />
    </ErrorBoundary>
  )
}
