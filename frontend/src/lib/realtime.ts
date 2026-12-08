import { io } from 'socket.io-client'
import type { Dish, KitchenOverview } from '../types'
import { API_URL, hasApi } from './api'

export type StockUpdate = (Pick<Dish, 'id' | 'stock'> & Partial<Pick<Dish, 'sold' | 'available'>>)[]

export interface RealtimeHandlers {
  onStock: (update: StockUpdate) => void
  onDish: (dish: Dish) => void
  onKitchen: (overview: KitchenOverview) => void
}

export function connectRealtime(handlers: RealtimeHandlers): () => void {
  if (!hasApi) return () => {}
  const socket = io(API_URL, { transports: ['websocket'] })
  socket.on('menu:stock', handlers.onStock)
  socket.on('menu:dish', handlers.onDish)
  socket.on('kitchen:overview', handlers.onKitchen)
  return () => {
    socket.disconnect()
  }
}
