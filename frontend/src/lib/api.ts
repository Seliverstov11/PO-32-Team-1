import type { Dish, SalePayload } from '../types'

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
  if (status === 409) return 'Конфликт данных: обновите меню'
  if (status >= 500) return 'Ошибка сервера. Попробуйте позже'
  return `Ошибка запроса (${status})`
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  let res: Response
  try {
    res = await fetch(API_URL + path, {
      ...init,
      headers: { 'Content-Type': 'application/json', ...init?.headers },
    })
  } catch {
    throw new ApiError('Нет связи с сервером')
  }
  if (!res.ok) throw new ApiError(messageForStatus(res.status), res.status)
  if (res.status === 204) return undefined as T
  return (await res.json()) as T
}

export function errorMessage(e: unknown): string {
  if (e instanceof ApiError) return e.message
  if (e instanceof Error && e.message) return e.message
  return 'Непредвиденная ошибка'
}

export const api = {
  getDishes: () => request<Dish[]>('/dishes'),
  createSale: (sale: SalePayload) =>
    request<void>('/sales', {
      method: 'POST',
      headers: { 'Idempotency-Key': sale.idempotencyKey },
      body: JSON.stringify(sale),
    }),
}
