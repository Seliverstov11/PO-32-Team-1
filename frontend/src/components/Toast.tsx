import { useEffect, useState } from 'react'
import { useStore } from '../store/useStore'

export function Toast() {
  const toast = useStore((s) => s.toast)
  const [hiddenKey, setHiddenKey] = useState(0)

  useEffect(() => {
    if (!toast) return
    const t = setTimeout(() => setHiddenKey(toast.key), toast.kind === 'error' ? 4000 : 2600)
    return () => clearTimeout(t)
  }, [toast])

  const visible = toast !== null && toast.key !== hiddenKey

  return (
    <div
      className={'toast ' + (toast?.kind ?? '') + (visible ? ' show' : '')}
      role={toast?.kind === 'error' ? 'alert' : 'status'}
    >
      {toast?.text}
    </div>
  )
}
