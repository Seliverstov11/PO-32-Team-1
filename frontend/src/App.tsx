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
  const applyStock = useStore((s) => s.applyStock)

  useEffect(() => {
    const ready = useStore.persist.hasHydrated()
      ? Promise.resolve()
      : new Promise<void>((resolve) => useStore.persist.onFinishHydration(() => resolve()))
    void ready.then(loadMenu)
    void refreshQueue()
  }, [loadMenu, refreshQueue])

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

  useEffect(() => connectRealtime(applyStock), [applyStock])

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
