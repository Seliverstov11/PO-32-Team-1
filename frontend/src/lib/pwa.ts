import { useStore } from '../store/useStore'

const CHECK_MS = 2 * 60_000

const idle = () => {
  const s = useStore.getState()
  return !s.cart.length && !s.paying && !s.syncing
}

export function setupUpdates(): void {
  if (!('serviceWorker' in navigator) || !import.meta.env.PROD) return
  let controlled = navigator.serviceWorker.controller !== null
  let pending = false
  const reloadWhenIdle = () => {
    if (!pending || !idle()) return
    pending = false
    window.location.reload()
  }
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!controlled) {
      controlled = true
      return
    }
    pending = true
    reloadWhenIdle()
  })
  useStore.subscribe(reloadWhenIdle)
  window.addEventListener('load', () => {
    navigator.serviceWorker
      .register('/sw.js', { scope: '/' })
      .then((registration) => {
        setInterval(() => {
          if (navigator.onLine) void registration.update().catch(() => {})
        }, CHECK_MS)
      })
      .catch(() => {})
  })
}
