import type { Dish, SaleLine, SaleSummary, StockState } from '../types'

export const LOW_STOCK = 4

export const RESTOCK_BATCH = 10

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
  if (!d.available || d.stock <= 0) return 'stop'
  if (d.stock <= LOW_STOCK) return 'low'
  return 'ok'
}

export function normalizeDish(d: Partial<Dish> & Pick<Dish, 'id'>): Dish {
  return {
    category: 'Горячее',
    name: '',
    description: '',
    price: 0,
    stock: 0,
    ...d,
    sold: d.sold ?? 0,
    available: d.available ?? true,
  }
}

export function businessDate(at = new Date()): string {
  return at.toLocaleDateString('en-CA')
}

export function clock(iso: string): string {
  return new Date(iso).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })
}

export function summarize(lines: Pick<SaleLine, 'name' | 'quantity'>[]): string {
  return lines.map((l) => (l.quantity > 1 ? `${l.name} ×${l.quantity}` : l.name)).join(', ')
}

export function saleLabel(sale: Pick<SaleSummary, 'number'>): string {
  return sale.number === null ? 'из очереди' : `#${sale.number}`
}
