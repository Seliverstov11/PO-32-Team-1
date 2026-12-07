import { io } from 'socket.io-client'
import type { Dish } from '../types'
import { API_URL, hasApi } from './api'

export type StockUpdate = Pick<Dish, 'id' | 'stock'>[]

export function connectRealtime(onStock: (update: StockUpdate) => void): () => void {
  if (!hasApi) return () => {}
  const socket = io(API_URL, { transports: ['websocket'] })
  socket.on('menu:stock', onStock)
  return () => {
    socket.disconnect()
  }
}
