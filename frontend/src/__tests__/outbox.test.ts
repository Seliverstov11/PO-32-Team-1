import { beforeEach, describe, expect, it } from 'vitest'
import { ApiError } from '../lib/api'
import { enqueue, flushOutbox, pendingCount } from '../lib/db'
import { canDrop } from '../store/useStore'
import type { OutboxOp } from '../types'

const sale = (key: string, minute: number): OutboxOp => ({
  kind: 'sale',
  idempotencyKey: key,
  paymentMethod: 'kaspi',
  receivedAmount: 700,
  items: [{ dishId: 1, quantity: 1 }],
  createdAt: `2026-12-14T10:${String(minute).padStart(2, '0')}:00.000Z`,
})

async function clear() {
  await flushOutbox(async () => {}, () => true)
}

describe('офлайн-очередь продаж', () => {
  beforeEach(clear)

  it('отклонённая продажа не блокирует остальные', async () => {
    await enqueue(sale('a', 1))
    await enqueue(sale('b', 2))
    await enqueue(sale('c', 3))
    const sent: string[] = []
    const result = await flushOutbox(async (op) => {
      if (op.idempotencyKey === 'a') throw new ApiError('Блюдо не найдено', 400)
      sent.push(op.idempotencyKey)
    }, canDrop)
    expect(sent).toEqual(['b', 'c'])
    expect(result.rejected.map((r) => r.op.idempotencyKey)).toEqual(['a'])
    expect(result.error).toBeUndefined()
    expect(await pendingCount()).toBe(0)
  })

  it('при обрыве связи операции остаются в очереди по порядку', async () => {
    await enqueue(sale('a', 1))
    await enqueue(sale('b', 2))
    const sent: string[] = []
    const result = await flushOutbox(async (op) => {
      if (op.idempotencyKey === 'b') throw new ApiError('Нет связи с сервером')
      sent.push(op.idempotencyKey)
    }, canDrop)
    expect(sent).toEqual(['a'])
    expect(result.error).toBeInstanceOf(ApiError)
    expect(await pendingCount()).toBe(1)
  })

  it.each([
    [500, false],
    [401, false],
    [403, false],
    [429, false],
    [400, true],
    [404, true],
    [409, true],
  ])('продажа с ответом %i удаляется из очереди: %s', (status, drop) => {
    expect(canDrop(sale('x', 1), new ApiError('ошибка', status))).toBe(drop)
  })

  it('ошибка сети не удаляет продажу', () => {
    expect(canDrop(sale('x', 1), new ApiError('Нет связи с сервером'))).toBe(false)
  })
})
