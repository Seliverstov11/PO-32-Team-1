import { useEffect, useState } from 'react'
import { ErrorBoundary } from './components/ErrorBoundary'
import { Header } from './components/Header'
import { Toast } from './components/Toast'
import type { AuthUser } from './lib/auth'
import { connectRealtime } from './lib/realtime'
import { screenFromHash, screensFor } from './screens'
import { Login } from './screens/Login'
import { useAuth } from './store/useAuth'
import { isOnline, useStore } from './store/useStore'

const RETRY_SYNC_MS = 30_000
const MENU_REFRESH_MS = 5 * 60_000

function syncQueued() {
  const s = useStore.getState()
  if (s.queue > 0 && isOnline(s) && !s.syncing) void s.sync()
}

function Workspace({ user }: { user: AuthUser }) {
  const [screen, setScreen] = useState(() => screenFromHash(user.role))
  const setBrowserOnline = useStore((s) => s.setBrowserOnline)
  const refreshQueue = useStore((s) => s.refreshQueue)
  const loadMenu = useStore((s) => s.loadMenu)
  const loadKitchen = useStore((s) => s.loadKitchen)
  const applyStock = useStore((s) => s.applyStock)
  const applyDish = useStore((s) => s.applyDish)
  const applyKitchen = useStore((s) => s.applyKitchen)
  const applySale = useStore((s) => s.applySale)
  const loadJournal = useStore((s) => s.loadJournal)
  const seesKitchen = user.role !== 'cashier'

  useEffect(() => {
    const ready = useStore.persist.hasHydrated()
      ? Promise.resolve()
      : new Promise<void>((resolve) => useStore.persist.onFinishHydration(() => resolve()))
    void ready.then(() => Promise.all([loadMenu(), seesKitchen ? loadKitchen() : undefined]))
    void refreshQueue().then(syncQueued)
    const timer = setInterval(syncQueued, RETRY_SYNC_MS)
    const refresh = () => {
      const s = useStore.getState()
      if (isOnline(s) && !s.paying && document.visibilityState === 'visible') void s.loadMenu(true)
    }
    const menuTimer = setInterval(refresh, MENU_REFRESH_MS)
    addEventListener('focus', refresh)
    return () => {
      clearInterval(timer)
      clearInterval(menuTimer)
      removeEventListener('focus', refresh)
    }
  }, [loadMenu, loadKitchen, refreshQueue, seesKitchen])

  useEffect(() => {
    const sync = () => {
      const next = screenFromHash(user.role)
      if (location.hash.slice(1) !== next) history.replaceState(null, '', '#' + next)
      setScreen(next)
    }
    sync()
    const onHash = () => {
      sync()
      scrollTo(0, 0)
    }
    addEventListener('hashchange', onHash)
    return () => removeEventListener('hashchange', onHash)
  }, [user.role])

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
        onConnect: syncQueued,
        onAuthError: (message) => useStore.getState().notify('Нет обновлений в реальном времени: ' + message, 'error'),
        onReconnect: () => {
          void loadMenu()
          if (seesKitchen) void loadKitchen()
          if (useStore.getState().journalStatus !== 'idle') void loadJournal()
        },
      }),
    [applyStock, applyDish, applyKitchen, applySale, loadMenu, loadKitchen, loadJournal, seesKitchen],
  )

  const screens = screensFor(user.role)
  const View = (screens.find((s) => s.id === screen) ?? screens[0]).view

  return (
    <div className="app">
      <Header screen={screen} screens={screens} user={user} />
      <main>
        <View />
      </main>
    </div>
  )
}

export function App() {
  const status = useAuth((s) => s.status)
  const user = useAuth((s) => s.user)
  const init = useAuth((s) => s.init)

  useEffect(() => {
    void init()
  }, [init])

  let body
  if (status === 'ready' && user) body = <Workspace key={user.id ?? 'local'} user={user} />
  else if (status === 'signedOut') body = <Login />
  else body = <div className="state boot">Загрузка…</div>

  return (
    <ErrorBoundary>
      {body}
      <Toast />
    </ErrorBoundary>
  )
}
