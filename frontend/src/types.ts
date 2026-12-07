export type Category = 'Первые' | 'Горячее' | 'Гарниры' | 'Салаты' | 'Выпечка' | 'Напитки' | 'Комбо'

export interface Dish {
  id: number
  category: Category
  name: string
  description: string
  price: number
  stock: number
  combo?: boolean
}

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

export type LoadStatus = 'idle' | 'loading' | 'ready' | 'error'

export type ToastKind = 'success' | 'error' | 'info'
