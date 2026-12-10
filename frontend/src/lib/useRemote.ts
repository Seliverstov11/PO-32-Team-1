import { useCallback, useEffect, useRef, useState } from 'react'
import { isOnline, useStore } from '../store/useStore'
import type { LoadStatus } from '../types'
import { ApiError, errorMessage, hasApi } from './api'
import { onServerEvent } from './realtime'

export interface Remote<T> {
  data: T | null
  status: LoadStatus
  error: string | null
  stale: boolean
  reload: () => void
}

interface Result<T> {
  source: () => Promise<T>
  value: T | null
  error: string | null
}

const REFRESH_DEBOUNCE_MS = 700

export function useRemote<T>(load: () => Promise<T>, events: string[] = []): Remote<T> {
  const online = useStore(isOnline)
  const [result, setResult] = useState<Result<T> | null>(null)
  const [pending, setPending] = useState(false)
  const seq = useRef(0)
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const eventKey = events.join(',')

  const fetchNow = useCallback(() => {
    const id = ++seq.current
    const request = hasApi ? load() : Promise.reject(new ApiError('Сервер не подключён: задайте VITE_API_URL'))
    request.then(
      (value) => {
        if (id !== seq.current) return
        setResult({ source: load, value, error: null })
        setPending(false)
      },
      (e: unknown) => {
        if (id !== seq.current) return
        setResult((prev) => ({
          source: load,
          value: prev?.source === load ? prev.value : null,
          error: errorMessage(e),
        }))
        setPending(false)
      },
    )
  }, [load])

  const reload = useCallback(() => {
    setPending(true)
    fetchNow()
  }, [fetchNow])

  useEffect(fetchNow, [fetchNow])

  const wasOnline = useRef(online)
  useEffect(() => {
    if (online && !wasOnline.current) fetchNow()
    wasOnline.current = online
  }, [online, fetchNow])

  useEffect(() => {
    if (!eventKey) return
    const off = onServerEvent(eventKey.split(','), () => {
      clearTimeout(timer.current)
      timer.current = setTimeout(fetchNow, REFRESH_DEBOUNCE_MS)
    })
    return () => {
      off()
      clearTimeout(timer.current)
    }
  }, [eventKey, fetchNow])

  const own = result?.source === load ? result : null
  const data = own?.value ?? null
  let status: LoadStatus = 'loading'
  if (data !== null) status = 'ready'
  else if (own && !pending) status = 'error'
  return { data, status, error: own?.error ?? null, stale: data !== null && (own?.error != null || !online), reload }
}
