export type Category = 'Первые' | 'Горячее' | 'Гарниры' | 'Салаты' | 'Выпечка' | 'Напитки' | 'Комбо'

export interface Dish {
  id: number
  category: Category
  name: string
  description: string
  price: number
  stock: number
  sold: number
  available: boolean
  combo?: boolean
}

export type CatalogDish = Pick<Dish, 'id' | 'category' | 'name' | 'description' | 'price'>

export type StockState = 'ok' | 'low' | 'stop'

export type PayMethod = 'cash' | 'kaspi'

export interface CartLine {
  id: number
  qty: number
}

export interface SalePayload {
  idempotencyKey: string
  paymentMethod: PayMethod
  receivedAmount: number
  items: { dishId: number; quantity: number }[]
  createdAt: string
}

export interface RestockOp {
  kind: 'restock'
  idempotencyKey: string
  dishId: number
  amount: number
  createdAt: string
}

export interface AvailabilityOp {
  kind: 'availability'
  idempotencyKey: string
  dishId: number
  available: boolean
  createdAt: string
}

export type KitchenOp = RestockOp | AvailabilityOp

export interface CancelOp {
  kind: 'cancel'
  idempotencyKey: string
  saleKey: string
  reason?: string
  createdAt: string
}

export type OutboxOp = ({ kind?: 'sale' } & SalePayload) | KitchenOp | CancelOp

export type SaleStatus = 'completed' | 'cancelled'

export type SaleSync = 'synced' | 'queued'

export type JournalFilter = 'all' | PayMethod

export interface SaleLine {
  dishId: number | string | null
  name: string
  quantity: number
  unitPrice: number
  lineTotal: number
}

export interface SaleSummary {
  id: string
  number: number | null
  idempotencyKey: string
  createdAt: string
  summary: string
  positions: number
  portions: number
  paymentMethod: PayMethod
  total: number
  status: SaleStatus
  sync: SaleSync
  offline: boolean
  cashier: string | null
  cancelQueued?: boolean
}

export interface SaleCancellation {
  at: string
  by: string | null
  reason: string | null
}

export interface SaleDetail extends SaleSummary {
  lines: SaleLine[]
  subtotal: number
  receivedAmount: number | null
  changeAmount: number
  syncedAt?: string
  cancellation: SaleCancellation | null
}

export interface SalesPage {
  date: string
  items: SaleSummary[]
  counts: Record<JournalFilter, number>
  nextCursor: number | null
}

export interface Recommendation {
  id: string
  title: string
  portions?: number
  reason: string
  urgent: boolean
}

export interface NextBreak {
  title: string
  time: string
  visitors?: number
}

export interface KitchenOverview {
  dailyPlan: number
  nextBreak: NextBreak | null
  recommendations: Recommendation[]
}

export interface Session {
  user: string
  shift: number
}

export type LoadStatus = 'idle' | 'loading' | 'ready' | 'error'

export type ToastKind = 'success' | 'error' | 'info'
