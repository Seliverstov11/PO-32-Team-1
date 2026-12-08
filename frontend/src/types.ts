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

export type OutboxOp = ({ kind?: 'sale' } & SalePayload) | KitchenOp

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
