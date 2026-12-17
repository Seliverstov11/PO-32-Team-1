import type {
  AvailabilityOp,
  CancelOp,
  CatalogDish,
  CategoryRef,
  Dish,
  Ingredient,
  JournalFilter,
  KitchenOverview,
  ManagerReport,
  MobileReport,
  MovementType,
  Shift,
  StaffMember,
  StockIngredientPayload,
  StockItem,
  StockOperation,
  SupplyPayload,
  SupplyRequest,
  SupplyStatus,
  ReceiptPayload,
  NewDishPayload,
  RecipeDish,
  RecipeMenu,
  RestockOp,
  SaleDetail,
  SalePayload,
  SalesPage,
  TechCard,
  TechCardPayload,
} from '../types'
import { accessToken, authEnabled, dropSession, refreshSession, type AuthUser, type Role } from './auth'

export const API_URL = (import.meta.env.VITE_API_URL ?? '').replace(/\/$/, '')

export const hasApi = API_URL !== ''

export class ApiError extends Error {
  readonly status?: number

  constructor(message: string, status?: number) {
    super(message)
    this.name = 'ApiError'
    this.status = status
  }
}

function messageForStatus(status: number): string {
  if (status === 400 || status === 422) return 'Сервер отклонил данные. Проверьте заказ'
  if (status === 401 || status === 403) return 'Нет доступа. Войдите заново'
  if (status === 404) return 'Не найдено на сервере'
  if (status === 409) return 'Конфликт данных: обновите данные'
  if (status >= 500) return 'Ошибка сервера. Попробуйте позже'
  return `Ошибка запроса (${status})`
}

async function serverMessage(res: Response): Promise<string> {
  try {
    const body = (await res.json()) as { message?: unknown }
    if (Array.isArray(body.message)) body.message = body.message.filter((m) => typeof m === 'string').join('; ')
    if (res.status === 409 && typeof body.message === 'string') return body.message
    if (res.status >= 500 && typeof body.message === 'string' && body.message !== 'Internal server error') {
      return `${messageForStatus(res.status)}: ${body.message}`
    }
    if (res.status === 403 && typeof body.message === 'string' && body.message !== 'Недостаточно прав') return body.message
    if ((res.status === 400 || res.status === 404) && typeof body.message === 'string') return body.message
  } catch {
    return messageForStatus(res.status)
  }
  return messageForStatus(res.status)
}

async function send(path: string, init: RequestInit | undefined, token: string | null): Promise<Response> {
  try {
    return await fetch(API_URL + path, {
      ...init,
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...init?.headers,
      },
    })
  } catch {
    throw new ApiError('Нет связи с сервером')
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  let res = await send(path, init, await accessToken())
  if (res.status === 401 && authEnabled) {
    const next = await refreshSession()
    if (next) res = await send(path, init, next.accessToken)
    if (res.status === 401) dropSession()
  }
  if (!res.ok) throw new ApiError(await serverMessage(res), res.status)
  if (res.status === 204) return undefined as T
  return (await res.json()) as T
}

export function isRejected(e: unknown): boolean {
  return (
    e instanceof ApiError &&
    e.status !== undefined &&
    e.status >= 400 &&
    e.status < 500 &&
    ![401, 403, 408, 429].includes(e.status)
  )
}

export function errorMessage(e: unknown): string {
  if (e instanceof ApiError) return e.message
  if (e instanceof Error && e.message) return e.message
  return 'Непредвиденная ошибка'
}

export const api = {
  getDishes: () => request<Dish[]>('/dishes'),
  createSale: (sale: SalePayload) =>
    request<SaleDetail>('/sales', {
      method: 'POST',
      headers: { 'Idempotency-Key': sale.idempotencyKey },
      body: JSON.stringify(sale),
    }),
  getSales: (params: { date: string; method: JournalFilter; cursor?: number | null }) => {
    const q = new URLSearchParams({ date: params.date, method: params.method })
    if (params.cursor) q.set('cursor', String(params.cursor))
    return request<SalesPage>('/sales?' + q.toString())
  },
  getSale: (idOrKey: string) => request<SaleDetail>(`/sales/${idOrKey}`),
  cancelSale: (op: CancelOp) =>
    request<SaleDetail>(`/sales/${op.saleKey}/cancel`, {
      method: 'POST',
      headers: { 'Idempotency-Key': op.idempotencyKey },
      body: JSON.stringify({ reason: op.reason, createdAt: op.createdAt }),
    }),
  getKitchen: () => request<KitchenOverview>('/kitchen/overview'),
  getCatalog: () => request<CatalogDish[]>('/dishes/catalog'),
  restock: (op: RestockOp) =>
    request<Dish | undefined>(`/dishes/${op.dishId}/restock`, {
      method: 'POST',
      headers: { 'Idempotency-Key': op.idempotencyKey },
      body: JSON.stringify({ amount: op.amount, createdAt: op.createdAt }),
    }),
  setAvailability: (op: AvailabilityOp) =>
    request<void>(`/dishes/${op.dishId}/availability`, {
      method: 'PATCH',
      headers: { 'Idempotency-Key': op.idempotencyKey },
      body: JSON.stringify({ available: op.available, createdAt: op.createdAt }),
    }),
  addToMenu: (dishId: number, stock: number) =>
    request<Dish>('/menu/today', {
      method: 'POST',
      body: JSON.stringify({ dishId, stock }),
    }),
  getRecipeMenu: (date: string) => request<RecipeMenu>('/recipes/menu?date=' + date),
  getTechCard: (dishId: string) => request<TechCard>(`/recipes/${dishId}`),
  saveTechCard: (dishId: string, card: TechCardPayload) =>
    request<TechCard>(`/recipes/${dishId}`, { method: 'PUT', body: JSON.stringify(card) }),
  getIngredients: () => request<Ingredient[]>('/ingredients'),
  getCategories: () => request<CategoryRef[]>('/categories'),
  getCatalogFor: (date: string) => request<CatalogDish[]>('/dishes/catalog?date=' + date),
  addToMenuOn: (dishId: string, date: string) =>
    request<unknown>('/menu/today', { method: 'POST', body: JSON.stringify({ dishId, date }) }),
  createDish: (dish: NewDishPayload) =>
    request<RecipeDish>('/dishes', { method: 'POST', body: JSON.stringify(dish) }),
  getManagerReport: () => request<ManagerReport>('/reports/manager'),
  getMobileReport: () => request<MobileReport>('/reports/mobile'),
  me: () => request<AuthUser>('/auth/me'),
  getStaff: () => request<StaffMember[]>('/staff'),
  updateStaff: (id: string, patch: { role?: Role; isActive?: boolean }) =>
    request<StaffMember>(`/staff/${id}`, { method: 'PATCH', body: JSON.stringify(patch) }),
  getStock: () => request<StockItem[]>('/ingredients?all=true'),
  createStockItem: (body: StockIngredientPayload) =>
    request<StockItem>('/ingredients', { method: 'POST', body: JSON.stringify(body) }),
  updateStockItem: (id: string, body: StockIngredientPayload) =>
    request<StockItem>(`/ingredients/${id}`, { method: 'PATCH', body: JSON.stringify(body) }),
  getStockOperations: (limit = 30) => request<{ items: StockOperation[]; next: string | null }>('/stock/operations?limit=' + limit),
  receipt: (body: ReceiptPayload, key: string) =>
    request<StockOperation>('/stock/receipts', { method: 'POST', headers: { 'Idempotency-Key': key }, body: JSON.stringify(body) }),
  adjust: (body: { reason: string; items: { ingredientId: string; actual: number }[] }, key: string) =>
    request<StockOperation>('/stock/adjustments', { method: 'POST', headers: { 'Idempotency-Key': key }, body: JSON.stringify(body) }),
  writeoff: (body: { reason: string; items: { ingredientId: string; quantity: number }[] }, key: string) =>
    request<StockOperation>('/stock/writeoffs', { method: 'POST', headers: { 'Idempotency-Key': key }, body: JSON.stringify(body) }),
  getSupplyRequests: () => request<SupplyRequest[]>('/supply-requests'),
  createSupplyRequest: (body: SupplyPayload, key: string) =>
    request<SupplyRequest>('/supply-requests', { method: 'POST', headers: { 'Idempotency-Key': key }, body: JSON.stringify(body) }),
  setSupplyStatus: (id: string, status: Extract<SupplyStatus, 'review' | 'approved' | 'rejected' | 'done'>, comment?: string) =>
    request<SupplyRequest>(`/supply-requests/${id}/status`, { method: 'PATCH', body: JSON.stringify({ status, comment }) }),
  getCurrentShift: () => request<{ shift: Shift | null }>('/shifts/current'),
  getShifts: (limit = 10) => request<Shift[]>('/shifts?limit=' + limit),
  openShift: (openingCash: number, key: string) =>
    request<Shift>('/shifts/open', {
      method: 'POST',
      headers: { 'Idempotency-Key': key },
      body: JSON.stringify({ openingCash }),
    }),
  moveCash: (type: MovementType, amount: number, reason: string, key: string) =>
    request<Shift>('/shifts/current/movements', {
      method: 'POST',
      headers: { 'Idempotency-Key': key },
      body: JSON.stringify({ type, amount, reason }),
    }),
  closeShift: (countedCash: number, note: string, key: string) =>
    request<Shift>('/shifts/current/close', {
      method: 'POST',
      headers: { 'Idempotency-Key': key },
      body: JSON.stringify({ countedCash, note: note || undefined }),
    }),
}
