import { openDB, type DBSchema } from 'idb'
import type { StateStorage } from 'zustand/middleware'
import type { SalePayload } from '../types'

interface KassaDB extends DBSchema {
  outbox: { key: string; value: SalePayload }
  state: { key: string; value: string }
}

const dbPromise = openDB<KassaDB>('peremena-kassa', 1, {
  upgrade(db) {
    db.createObjectStore('outbox', { keyPath: 'idempotencyKey' })
    db.createObjectStore('state')
  },
})

export const idbStorage: StateStorage = {
  async getItem(name) {
    return (await (await dbPromise).get('state', name)) ?? null
  },
  async setItem(name, value) {
    await (await dbPromise).put('state', value, name)
  },
  async removeItem(name) {
    await (await dbPromise).delete('state', name)
  },
}

export async function enqueue(sale: SalePayload): Promise<void> {
  await (await dbPromise).put('outbox', sale)
}

export async function pendingCount(): Promise<number> {
  return (await dbPromise).count('outbox')
}

export async function flushOutbox(send: (sale: SalePayload) => Promise<void>): Promise<string[]> {
  const db = await dbPromise
  const sent: string[] = []
  for (const sale of await db.getAll('outbox')) {
    await send(sale)
    await db.delete('outbox', sale.idempotencyKey)
    sent.push(sale.idempotencyKey)
  }
  return sent
}
