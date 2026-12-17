export type Category = 'Первое' | 'Горячее' | 'Гарниры' | 'Салаты' | 'Выпечка' | 'Напитки' | 'Комбо'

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
  items: { dishId: number; quantity: number; unitPrice?: number }[]
  createdAt: string
  menuAt?: string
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

export type SaleSync = 'synced' | 'queued' | 'rejected'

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
  rejectReason?: string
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

export type LoadStatus = 'idle' | 'loading' | 'ready' | 'error'

export type ToastKind = 'success' | 'error' | 'info'

export type Unit = 'kg' | 'l' | 'pcs'

export interface Economics {
  cost: number | null
  margin: number | null
  marginPct: number | null
}

export interface RecipeDish extends Economics {
  id: string
  name: string
  category: string
  categoryId: string
  description: string
  price: number
  combo: boolean
  hasCard: boolean
  ingredients: number
}

export interface RecipeMenu {
  date: string
  today: boolean
  dishes: RecipeDish[]
}

export interface TechCardLine {
  ingredientId?: string | null
  stocked?: boolean
  name: string
  unit: Unit
  unitCost?: number | null
  quantity: number
  perPortion?: number
  cost?: number | null
  stock?: number | null
}

export interface TechCard extends Economics {
  dish: Pick<RecipeDish, 'id' | 'name' | 'category' | 'price' | 'description'>
  exists: boolean
  outputGrams: number | null
  batchPortions?: number
  notes: string
  items: TechCardLine[]
  updatedAt: string | null
  updatedBy: string | null
}

export interface TechCardPayload {
  outputGrams: number | null
  batchPortions?: number
  notes: string
  items: TechCardLine[]
}

export interface Ingredient {
  id: string
  name: string
  unit: Unit
  unitCost: number
  stock?: number
  minStock?: number | null
  low?: boolean
  out?: boolean
}

export interface CategoryRef {
  id: string
  name: string
}

export interface NewDishPayload {
  name: string
  categoryId: string
  price: number
  description?: string
  menuDate: string
}

export interface TopDish {
  dishId: string | null
  name: string
  portions: number
  revenue: number
}

export interface PeriodStats {
  from: string
  to: string
  revenue: number
  checks: number
  avgCheck: number
  cancelled: { count: number; amount: number }
  payments: Record<PayMethod, number>
  top: TopDish[]
}

export interface ManagerReport {
  generatedAt: string
  date: string
  shift: PeriodStats
  week: PeriodStats & { days: { date: string; revenue: number; checks: number }[] }
  stock: {
    lowStockThreshold: number
    left: number
    items: { id: string; name: string; stock: number; sold: number; state: StockState }[]
    stopList: { id: string; name: string; stock: number; available: boolean }[]
  }
}

export type MovementType = 'deposit' | 'withdrawal'

export interface CashMovement {
  id: string
  type: MovementType
  amount: number
  reason: string
  by: string | null
  createdAt: string
}

export interface Shift {
  id: string
  number: number
  status: 'open' | 'closed'
  openedAt: string
  openedBy: string | null
  closedAt: string | null
  closedBy: string | null
  openingCash: number
  cashSales: number
  kaspiSales: number
  checks: number
  deposits: number
  withdrawals: number
  expectedCash: number
  countedCash: number | null
  difference: number | null
  closeNote: string | null
  movements: CashMovement[]
}

export interface StaffMember {
  id: string
  fullName: string
  role: 'manager' | 'cashier' | 'cook'
  roleDescription: string | null
  isActive: boolean
  lastSeenAt: string | null
  online: boolean
  createdAt: string
}

export interface BreakLoad {
  title: string
  time: string
  expected: number | null
  checks: number
  revenue: number
  status: 'past' | 'now' | 'next'
}

export interface MobileReport {
  generatedAt: string
  date: string
  shift: Pick<PeriodStats, 'revenue' | 'checks' | 'avgCheck' | 'payments' | 'cancelled'>
  week: Pick<PeriodStats, 'revenue' | 'checks' | 'avgCheck' | 'from' | 'to'>
  cashShift: Pick<Shift, 'number' | 'openedAt' | 'expectedCash' | 'cashSales' | 'kaspiSales'> | null
  breaks: BreakLoad[]
  kitchen: {
    dailyPlan: number
    sold: number
    left: number
    lowStock: { id: string; name: string; stock: number }[]
    stopList: { id: string; name: string; stock: number; available: boolean }[]
    nextBreak: NextBreak | null
    urgent: number
  }
}

export interface StockItem {
  id: string
  name: string
  unit: Unit
  unitTitle: string
  baseUnit: string
  unitCost: number
  stock: number
  minStock: number | null
  low: boolean
  out: boolean
  active: boolean
  usedInCards: number
  updatedAt: string
}

export type StockOpType = 'receipt' | 'adjustment' | 'writeoff' | 'cooking'

export interface StockMovement {
  id: string
  ingredientId: string
  name: string
  unit: Unit
  quantity: number
  balanceAfter: number
  unitCost: number | null
  requestItemId: string | null
}

export interface StockOperation {
  id: string
  idempotencyKey: string
  type: StockOpType
  reason: string | null
  by: string | null
  requestId: string | null
  requestNumber: number | null
  kitchenOperationId: string | null
  dishId: string | null
  dishName: string | null
  portions: number | null
  createdAt: string
  movements: StockMovement[]
}

export interface StockIngredientPayload {
  name?: string
  unit?: Unit
  unitCost?: number
  minStock?: number | null
  active?: boolean
}

export type SupplyStatus = 'new' | 'review' | 'approved' | 'rejected' | 'partial' | 'done'

export interface SupplyItem {
  id: string
  ingredientId: string | null
  name: string
  unit: Unit
  unitTitle: string
  quantity: number
  received: number
  remaining: number
  stock: number | null
}

export interface SupplyRequest {
  id: string
  number: number
  status: SupplyStatus
  statusTitle: string
  comment: string | null
  decisionComment: string | null
  createdBy: string | null
  createdById: string | null
  decidedBy: string | null
  decidedAt: string | null
  createdAt: string
  updatedAt: string
  progress: number
  items: SupplyItem[]
}

export interface ReceiptPayload {
  requestId?: string
  comment?: string
  items: { ingredientId: string; quantity: number; unitCost: number; requestItemId?: string }[]
}

export interface SupplyPayload {
  comment?: string
  items: { quantity: number; ingredientId?: string; name?: string; unit?: Unit }[]
}
