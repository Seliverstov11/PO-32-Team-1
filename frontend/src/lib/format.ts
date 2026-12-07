import type { Dish, StockState } from '../types'

export const LOW_STOCK = 4

export function money(n: number): string {
  return Math.round(n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ' ') + ' ₸'
}

export function plural(n: number, forms: [string, string, string]): string {
  const a = Math.abs(n) % 100
  const b = a % 10
  if (a > 10 && a < 20) return forms[2]
  if (b > 1 && b < 5) return forms[1]
  if (b === 1) return forms[0]
  return forms[2]
}

export function stockState(d: Dish): StockState {
  if (d.stock <= 0) return 'stop'
  if (d.stock <= LOW_STOCK) return 'low'
  return 'ok'
}
