import { io } from 'socket.io-client'
import type { Dish, KitchenOverview, SaleSummary } from '../types'
import { API_URL, hasApi } from './api'

export type StockUpdate = (Pick<Dish, 'id' | 'stock'> & Partial<Pick<Dish, 'sold' | 'available'>>)[]

export type ServerSale = Omit<SaleSummary, 'idempotencyKey' | 'cancelQueued'> & { idempotencyKey: string | null }

export interface RealtimeHandlers {
  onStock: (update: StockUpdate) => void
  onDish: (dish: Dish) => void
  onKitchen: (overview: KitchenOverview) => void
  onSale: (sale: ServerSale) => void
  onReconnect: () => void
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
  const socket = io(API_URL, { transports: ['websocket'] })
  let connected = false
  socket.on('connect', () => {
    if (connected) {
      handlers.onReconnect()
      for (const l of listeners) l('reconnect')
    }
    connected = true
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
    socket.disconnect()
  }
}
