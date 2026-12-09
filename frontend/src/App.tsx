import { useEffect, useState } from 'react'
import { ErrorBoundary } from './components/ErrorBoundary'
import { Header } from './components/Header'
import { Toast } from './components/Toast'
import { connectRealtime } from './lib/realtime'
import { SCREENS, screenFromHash } from './screens'
import { Pos } from './screens/Pos'
import { useStore } from './store/useStore'

export function App() {
  const [screen, setScreen] = useState(screenFromHash)
  const setBrowserOnline = useStore((s) => s.setBrowserOnline)
  const refreshQueue = useStore((s) => s.refreshQueue)
  const loadMenu = useStore((s) => s.loadMenu)
  const loadKitchen = useStore((s) => s.loadKitchen)
  const applyStock = useStore((s) => s.applyStock)
  const applyDish = useStore((s) => s.applyDish)
  const applyKitchen = useStore((s) => s.applyKitchen)
  const applySale = useStore((s) => s.applySale)
  const loadJournal = useStore((s) => s.loadJournal)

  useEffect(() => {
    const ready = useStore.persist.hasHydrated()
      ? Promise.resolve()
      : new Promise<void>((resolve) => useStore.persist.onFinishHydration(() => resolve()))
    void ready.then(() => Promise.all([loadMenu(), loadKitchen()]))
    void refreshQueue()
  }, [loadMenu, loadKitchen, refreshQueue])

  useEffect(() => {
    const onHash = () => {
      setScreen(screenFromHash())
      scrollTo(0, 0)
    }
    addEventListener('hashchange', onHash)
    return () => removeEventListener('hashchange', onHash)
  }, [])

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
    () =>
      connectRealtime({
        onStock: applyStock,
        onDish: applyDish,
        onKitchen: applyKitchen,
        onSale: applySale,
        onReconnect: () => {
          void loadMenu()
          void loadKitchen()
          if (useStore.getState().journalStatus !== 'idle') void loadJournal()
        },
      }),
    [applyStock, applyDish, applyKitchen, applySale, loadMenu, loadKitchen, loadJournal],
  )

  const View = SCREENS.find((s) => s.id === screen)?.view ?? Pos

  return (
    <ErrorBoundary>
      <div className="app">
        <Header screen={screen} />
        <main>
          <View />
        </main>
      </div>
      <Toast />
    </ErrorBoundary>
  )
}
