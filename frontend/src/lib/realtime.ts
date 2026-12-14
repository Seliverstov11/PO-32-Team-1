import { io } from 'socket.io-client'
import type { Dish, KitchenOverview, SaleSummary } from '../types'
import { API_URL, hasApi } from './api'
import { accessToken, authEnabled, refreshSession } from './auth'

const RETRY_MS = 5_000

export type StockUpdate = (Pick<Dish, 'id' | 'stock'> & Partial<Pick<Dish, 'sold' | 'available'>>)[]

export type ServerSale = Omit<SaleSummary, 'idempotencyKey' | 'cancelQueued'> & { idempotencyKey: string | null }

export interface RealtimeHandlers {
  onStock: (update: StockUpdate) => void
  onDish: (dish: Dish) => void
  onKitchen: (overview: KitchenOverview) => void
  onSale: (sale: ServerSale) => void
  onReconnect: () => void
  onConnect?: () => void
  onAuthError?: (message: string) => void
}

type ServerListener = (event: string) => void

const listeners = new Set<ServerListener>()

export function onServerEvent(events: string[], handler: () => void): () => void {
  const listener: ServerListener = (event) => {
    if (event === 'reconnect' || events.includes(event)) handler()
  }
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function emitLocal(event: string): void {
  for (const l of listeners) l(event)
}

export function connectRealtime(handlers: RealtimeHandlers): () => void {
  if (!hasApi) return () => {}
  const socket = io(API_URL, {
    transports: ['websocket'],
    auth: (cb) => {
      void accessToken().then(
        (token) => cb(token ? { token } : {}),
        () => cb({}),
      )
    },
  })
  let connected = false
  let closed = false
  let warned = false
  let retry: ReturnType<typeof setTimeout> | undefined
  socket.on('connect', () => {
    if (connected) {
      handlers.onReconnect()
      for (const l of listeners) l('reconnect')
    }
    connected = true
    warned = false
    handlers.onConnect?.()
  })
  socket.on('auth:error', (e: { status?: number; message?: string }) => {
    if (!warned) handlers.onAuthError?.(e.message ?? 'Нет доступа к обновлениям')
    warned = true
    if (authEnabled && e.status === 401) void refreshSession()
  })
  socket.on('disconnect', (reason) => {
    if (closed || reason !== 'io server disconnect') return
    clearTimeout(retry)
    retry = setTimeout(() => {
      if (!closed) socket.connect()
    }, RETRY_MS)
  })
  socket.onAny((event: string) => {
    for (const l of listeners) l(event)
  })
  socket.on('menu:stock', handlers.onStock)
  socket.on('menu:dish', handlers.onDish)
  socket.on('kitchen:overview', handlers.onKitchen)
  socket.on('sales:new', handlers.onSale)
  socket.on('sales:updated', handlers.onSale)
  return () => {
    closed = true
    clearTimeout(retry)
    socket.disconnect()
  }
}
