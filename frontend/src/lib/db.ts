import { openDB, type DBSchema } from 'idb'
import type { StateStorage } from 'zustand/middleware'
import type { OutboxOp } from '../types'

interface KassaDB extends DBSchema {
  outbox: { key: string; value: OutboxOp }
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

export async function enqueue(op: OutboxOp): Promise<void> {
  await (await dbPromise).put('outbox', op)
}

export async function pendingCount(): Promise<number> {
  return (await dbPromise).count('outbox')
}

export interface Rejected {
  op: OutboxOp
  error: unknown
}

export interface FlushResult {
  sent: number
  rejected: Rejected[]
  error?: unknown
}

export async function flushOutbox(
  send: (op: OutboxOp) => Promise<void>,
  canDrop: (op: OutboxOp, error: unknown) => boolean,
): Promise<FlushResult> {
  const db = await dbPromise
  const ops = (await db.getAll('outbox')).sort((a, b) => a.createdAt.localeCompare(b.createdAt))
  const result: FlushResult = { sent: 0, rejected: [] }
  for (const op of ops) {
    try {
      await send(op)
      result.sent++
    } catch (e) {
      if (!canDrop(op, e)) {
        result.error = e
        return result
      }
      result.rejected.push({ op, error: e })
    }
    await db.delete('outbox', op.idempotencyKey)
  }
  return result
}
