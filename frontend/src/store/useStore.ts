import { create } from 'zustand'
import { createJSONStorage, persist } from 'zustand/middleware'
import { DEMO_CATALOG, DEMO_DISHES, DEMO_KITCHEN } from '../data/seed'
import { api, errorMessage, hasApi, isRejected } from '../lib/api'
import { enqueue, flushOutbox, idbStorage, pendingCount } from '../lib/db'
import { money, normalizeDish, RESTOCK_BATCH, stockState } from '../lib/format'
import type { StockUpdate } from '../lib/realtime'
import type {
  CartLine,
  CatalogDish,
  Dish,
  KitchenOp,
  KitchenOverview,
  LoadStatus,
  OutboxOp,
  PayMethod,
  SalePayload,
  ToastKind,
} from '../types'

interface Toast {
  text: string
  kind: ToastKind
  key: number
}

interface SyncResult {
  sent: number
  failed: boolean
  rejected: number
}

interface KassaState {
  dishes: Dish[]
  menuStatus: LoadStatus
  menuError: string | null
  kitchen: KitchenOverview | null
  kitchenStatus: LoadStatus
  kitchenError: string | null
  catalog: CatalogDish[]
  catalogStatus: LoadStatus
  catalogError: string | null
  cart: CartLine[]
  method: PayMethod
  received: number
  checkNo: number
  paying: boolean
  browserOnline: boolean
  forcedOffline: boolean
  syncing: boolean
  queue: number
  toast: Toast | null

  notify: (text: string, kind?: ToastKind) => void
  loadMenu: () => Promise<void>
  loadKitchen: () => Promise<void>
  loadCatalog: () => Promise<void>
  addToCart: (id: number) => void
  decrement: (id: number) => void
  clearCart: () => void
  setMethod: (method: PayMethod) => void
  setReceived: (amount: number) => void
  pay: () => Promise<void>
  restock: (id: number, amount?: number) => Promise<boolean>
  setAvailability: (id: number, available: boolean) => Promise<boolean>
  addToMenu: (dishId: number, stock: number) => Promise<boolean>
  applyStock: (update: StockUpdate) => void
  applyDish: (dish: Dish) => void
  applyKitchen: (overview: KitchenOverview) => void
  setBrowserOnline: (online: boolean) => void
  toggleForcedOffline: () => void
  refreshQueue: () => Promise<void>
  sync: () => Promise<SyncResult>
}

export const isOnline = (s: Pick<KassaState, 'browserOnline' | 'forcedOffline'>) => s.browserOnline && !s.forcedOffline

export const findDish = (s: Pick<KassaState, 'dishes'>, id: number) => s.dishes.find((d) => d.id === id)

export const cartTotal = (s: Pick<KassaState, 'dishes' | 'cart'>) =>
  s.cart.reduce((sum, l) => sum + (findDish(s, l.id)?.price ?? 0) * l.qty, 0)

function sendOp(op: OutboxOp): Promise<void> {
  if (!hasApi) return Promise.resolve()
  if (op.kind === 'restock') return api.restock(op)
  if (op.kind === 'availability') return api.setAvailability(op)
  const { idempotencyKey, paymentMethod, receivedAmount, items, createdAt } = op
  return api.createSale({ idempotencyKey, paymentMethod, receivedAmount, items, createdAt })
}

const canDrop = (op: OutboxOp, e: unknown) => (op.kind === 'restock' || op.kind === 'availability') && isRejected(e)

let running: Promise<SyncResult> | null = null

export const useStore = create<KassaState>()(
  persist(
    (set, get) => {
      const patchDish = (id: number, patch: (d: Dish) => Partial<Dish>) =>
        set((s) => ({ dishes: s.dishes.map((d) => (d.id === id ? { ...d, ...patch(d) } : d)) }))

      const deliver = async (): Promise<{ note: string; ok: boolean }> => {
        if (!isOnline(get())) {
          await get().refreshQueue()
          return { note: ' · Сохранено офлайн', ok: true }
        }
        const result = await get().sync()
        if (result.rejected) return { note: '', ok: false }
        return { note: result.failed ? ' · Сервер недоступен, отправим позже' : '', ok: true }
      }

      const queueKitchenOp = async (op: KitchenOp, apply: () => void): Promise<boolean> => {
        try {
          await enqueue(op)
        } catch (e) {
          get().notify('Изменение не сохранено: ' + errorMessage(e), 'error')
          return false
        }
        apply()
        return true
      }

      const doSync = async (): Promise<SyncResult> => {
        set({ syncing: true })
        let sent = 0
        let failed = false
        let rejected = 0
        try {
          const result = await flushOutbox(sendOp, canDrop)
          sent = result.sent
          rejected = result.rejected.length
        } catch {
          failed = true
        }
        set({ syncing: false })
        await get().refreshQueue()
        if (rejected) {
          get().notify('Сервер отклонил изменения кухни, данные обновлены', 'error')
          void get().loadMenu()
        }
        return { sent, failed, rejected }
      }

      return {
        dishes: [],
        menuStatus: 'idle',
        menuError: null,
        kitchen: null,
        kitchenStatus: 'idle',
        kitchenError: null,
        catalog: [],
        catalogStatus: 'idle',
        catalogError: null,
        cart: [],
        method: 'cash',
        received: 0,
        checkNo: 1,
        paying: false,
        browserOnline: typeof navigator === 'undefined' ? true : navigator.onLine,
        forcedOffline: false,
        syncing: false,
        queue: 0,
        toast: null,

        notify: (text, kind = 'info') => set({ toast: { text, kind, key: Date.now() } }),

        loadMenu: async () => {
          if (!hasApi) {
            set((s) => ({ dishes: s.dishes.length ? s.dishes : DEMO_DISHES, menuStatus: 'ready', menuError: null }))
            return
          }
          set({ menuStatus: 'loading', menuError: null })
          try {
            const dishes = (await api.getDishes()).map(normalizeDish)
            set({ dishes, menuStatus: 'ready' })
          } catch (e) {
            if (get().dishes.length) {
              set({ menuStatus: 'ready' })
              get().notify('Меню из сохранённой копии: ' + errorMessage(e), 'error')
            } else {
              set({ menuStatus: 'error', menuError: errorMessage(e) })
            }
          }
        },

        loadKitchen: async () => {
          if (!hasApi) {
            set({ kitchen: DEMO_KITCHEN, kitchenStatus: 'ready', kitchenError: null })
            return
          }
          set({ kitchenStatus: 'loading', kitchenError: null })
          try {
            set({ kitchen: await api.getKitchen(), kitchenStatus: 'ready' })
          } catch (e) {
            if (get().kitchen) set({ kitchenStatus: 'ready' })
            else set({ kitchenStatus: 'error', kitchenError: errorMessage(e) })
          }
        },

        loadCatalog: async () => {
          if (!hasApi) {
            set({ catalog: DEMO_CATALOG, catalogStatus: 'ready', catalogError: null })
            return
          }
          set({ catalogStatus: 'loading', catalogError: null })
          try {
            set({ catalog: await api.getCatalog(), catalogStatus: 'ready' })
          } catch (e) {
            set({ catalogStatus: 'error', catalogError: errorMessage(e) })
          }
        },

        addToCart: (id) => {
          const s = get()
          const dish = findDish(s, id)
          if (!dish) return
          if (!dish.available) {
            s.notify(`«${dish.name}» в стоп-листе`, 'error')
            return
          }
          const line = s.cart.find((l) => l.id === id)
          if ((line?.qty ?? 0) + 1 > dish.stock) {
            s.notify(`Осталось только ${dish.stock} порц.: «${dish.name}»`, 'error')
            return
          }
          set({
            cart: line ? s.cart.map((l) => (l.id === id ? { ...l, qty: l.qty + 1 } : l)) : [...s.cart, { id, qty: 1 }],
          })
        },

        decrement: (id) =>
          set((s) => ({
            cart: s.cart.map((l) => (l.id === id ? { ...l, qty: l.qty - 1 } : l)).filter((l) => l.qty > 0),
          })),

        clearCart: () => set({ cart: [], received: 0 }),

        setMethod: (method) => set({ method }),

        setReceived: (received) => set({ received: Number.isFinite(received) && received > 0 ? Math.floor(received) : 0 }),

        pay: async () => {
          const s = get()
          if (s.paying) return
          const total = cartTotal(s)
          if (!s.cart.length) return
          const stopped = s.cart.map((l) => findDish(s, l.id)).find((d) => !d || stockState(d) === 'stop')
          if (stopped) {
            s.notify(`«${stopped.name}» сейчас недоступно, уберите из чека`, 'error')
            return
          }
          if (s.method === 'cash' && s.received < total) {
            s.notify(`Не хватает ${money(total - s.received)}`, 'error')
            return
          }
          set({ paying: true })
          const sale: SalePayload = {
            idempotencyKey: crypto.randomUUID(),
            paymentMethod: s.method,
            receivedAmount: s.method === 'cash' ? s.received : total,
            items: s.cart.map((l) => ({ dishId: l.id, quantity: l.qty })),
            createdAt: new Date().toISOString(),
          }
          try {
            await enqueue({ kind: 'sale', ...sale })
          } catch (e) {
            set({ paying: false })
            s.notify('Чек не сохранён: ' + errorMessage(e), 'error')
            return
          }
          const change = s.method === 'cash' ? s.received - total : 0
          set({
            dishes: s.dishes.map((d) => {
              const line = s.cart.find((l) => l.id === d.id)
              return line ? { ...d, stock: d.stock - line.qty, sold: d.sold + line.qty } : d
            }),
            checkNo: s.checkNo + 1,
            cart: [],
            received: 0,
          })
          const { note } = await deliver()
          set({ paying: false })
          get().notify(`Чек #${s.checkNo} пробит` + (change ? ` · Сдача ${money(change)}` : '') + note, 'success')
        },

        restock: async (id, amount = RESTOCK_BATCH) => {
          const dish = findDish(get(), id)
          if (!dish) return false
          const op: KitchenOp = {
            kind: 'restock',
            idempotencyKey: crypto.randomUUID(),
            dishId: id,
            amount,
            createdAt: new Date().toISOString(),
          }
          const queued = await queueKitchenOp(op, () => patchDish(id, (d) => ({ stock: Math.max(0, d.stock) + amount })))
          if (!queued) return false
          const { note, ok } = await deliver()
          if (!ok) return false
          const stock = findDish(get(), id)?.stock ?? 0
          get().notify(`«${dish.name}»: +${amount} порц. · осталось ${stock}` + note, 'success')
          return true
        },

        setAvailability: async (id, available) => {
          const dish = findDish(get(), id)
          if (!dish || dish.available === available) return false
          const op: KitchenOp = {
            kind: 'availability',
            idempotencyKey: crypto.randomUUID(),
            dishId: id,
            available,
            createdAt: new Date().toISOString(),
          }
          const queued = await queueKitchenOp(op, () => {
            patchDish(id, () => ({ available }))
            if (!available) set((s) => ({ cart: s.cart.filter((l) => l.id !== id) }))
          })
          if (!queued) return false
          const { note, ok } = await deliver()
          if (!ok) return false
          get().notify(`«${dish.name}» ${available ? 'снова в продаже' : 'в стоп-листе'}` + note, 'success')
          return true
        },

        addToMenu: async (dishId, stock) => {
          const s = get()
          if (findDish(s, dishId)) {
            s.notify('Это блюдо уже есть в меню дня', 'error')
            return false
          }
          if (!hasApi) {
            const item = s.catalog.find((c) => c.id === dishId)
            if (!item) return false
            set((st) => ({ dishes: [...st.dishes, normalizeDish({ ...item, stock, sold: 0, available: true })] }))
            s.notify(`«${item.name}» добавлено в меню дня · ${stock} порц.`, 'success')
            return true
          }
          if (!isOnline(s)) {
            s.notify('Добавить блюдо можно только при связи с сервером', 'error')
            return false
          }
          try {
            const dish = normalizeDish(await api.addToMenu(dishId, stock))
            get().applyDish(dish)
            get().notify(`«${dish.name}» добавлено в меню дня · ${dish.stock} порц.`, 'success')
            return true
          } catch (e) {
            get().notify('Не удалось добавить блюдо: ' + errorMessage(e), 'error')
            return false
          }
        },

        applyStock: (update) =>
          set((s) => ({
            dishes: s.dishes.map((d) => {
              const u = update.find((x) => x.id === d.id)
              return u ? { ...d, ...u } : d
            }),
          })),

        applyDish: (dish) =>
          set((s) => {
            const next = normalizeDish(dish)
            return s.dishes.some((d) => d.id === next.id)
              ? { dishes: s.dishes.map((d) => (d.id === next.id ? next : d)) }
              : { dishes: [...s.dishes, next] }
          }),

        applyKitchen: (kitchen) => set({ kitchen, kitchenStatus: 'ready', kitchenError: null }),

        setBrowserOnline: (browserOnline) => {
          const wasOnline = isOnline(get())
          set({ browserOnline })
          if (!wasOnline && isOnline(get())) void get().sync()
        },

        toggleForcedOffline: () => {
          set((s) => ({ forcedOffline: !s.forcedOffline }))
          const online = isOnline(get())
          get().notify(online ? 'Связь восстановлена' : 'Связь пропала. Изменения сохраняются на устройстве')
          if (online) void get().sync()
        },

        refreshQueue: async () => {
          set({ queue: await pendingCount() })
        },

        sync: async () => {
          if (!isOnline(get())) return { sent: 0, failed: false, rejected: 0 }
          while (running) await running
          running = doSync()
          try {
            return await running
          } finally {
            running = null
          }
        },
      }
    },
    {
      name: 'kassa',
      version: 2,
      storage: createJSONStorage(() => idbStorage),
      partialize: (s) => ({
        dishes: s.dishes,
        kitchen: s.kitchen,
        cart: s.cart,
        method: s.method,
        checkNo: s.checkNo,
      }),
      migrate: (persisted) => {
        const p = (persisted ?? {}) as Partial<KassaState>
        return { ...p, dishes: (p.dishes ?? []).map(normalizeDish) } as KassaState
      },
    },
  ),
)
